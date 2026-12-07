import * as THREE from 'three';
import { GLTFLoader } from './build/jsm/loaders/GLTFLoader.js';
import { configureMeshes, createKeyVisual, CRYSTAL_COLORS } from './lighting.js';

export class EnemySystem {
    constructor(scene, camera) {
        this.scene = scene;
        this.camera = camera;
        this.loader = new GLTFLoader();
        // Referência ao sistema de armas do jogador.
        this.weaponSystem = null;
        this.playerController = null;

        // Sistema de vida do jogador.
        this.playerHealth = 100;
        this.playerDead = false;
        this.onPlayerDamage = null;
        // Avisa cada impacto no jogador (true = bloqueado pelo escudo), para tocar sons.
        this.onPlayerHit = null;
        // Avisos dos inimigos (recebem o inimigo), para tocar sons saindo dele.
        this.onEnemyHit = null;
        this.onEnemyShoot = null;
        this.onEnemyDeath = null;

        // Sistema de invencibilidade.
        this.invincibilityActive = false;
        this.savedPlayerHealth = null;
        this.onInvincibilityChange = null;

        // Vetores reutilizados para calcular a direção do jogador.
        this.playerPosition = new THREE.Vector3();
        this.enemyDirection = new THREE.Vector3();

        this.enemies = [];
        this.isNight = false;
        this.enemyLightIntensity = 4;
        this.keys = [];
        this.keysVisible = true;

        // Modelo-base utilizado para criar os projéteis dos inimigos.
        this.projectileTemplate = null;

        // Projéteis disparados pelos inimigos.
        this.projectiles = [];

        // Configurações dos disparos.
        this.projectileSpeed = 12;
        this.projectileMaxDistance = 40;
        this.shootInterval = 2.5;
        this.shootRadius = 15;
        this.shootAngleTolerance = 0.2;

        // Obstáculos do cenário (paredes, portas, chão e árvores), definidos pelo main.js.
        this.getObstacles = null;
        this.raycaster = new THREE.Raycaster();
        this.rayOrigin = new THREE.Vector3();
        this.rayDirection = new THREE.Vector3();

        // A linha de visão é recalculada em intervalos, pois o raycast tem custo.
        this.sightInterval = 0.2;
        // Distância mínima mantida entre o corpo do inimigo e uma parede.
        this.enemyRadius = 1;
        // Alcance, a partir do centro do corpo, para procurar piso embaixo do inimigo.
        this.floorProbe = 4;
        this.down = new THREE.Vector3(0, -1, 0);
        this.slideDirection = new THREE.Vector3();

        // Modelos, pontos de vida, posições e orientações dos quatro inimigos.
        this.enemyConfig = [
            { 
                model: 'Ghost1',
                health: 5,
                position: new THREE.Vector3(0, 14.55, -28),
                rotation: Math.PI,
                movementRadiusZ: 0.2
            },
            {
                model: 'Ghost1',
                health: 5,
                position: new THREE.Vector3(-16, 0, -6),
                rotation: Math.PI
            },
            {
                model: 'Ghost2',
                health: 3,
                position: new THREE.Vector3(0, 0, 23),
                rotation: Math.PI / 2
            },
            {
                model: 'Ghost2',
                health: 3,
                position: new THREE.Vector3(16, 0, -6),
                rotation: -Math.PI / 2
            }
        ];

        // Altura dos fantasmas: define a escala do modelo, o centro do corpo
        // (de onde saem os disparos) e a posição da luz e da barra de vida.
        this.enemyHeight = 2.6;

        this.fadeDuration = 1.5;
        this.elapsedTime = 0;
    }

    // Poly Pizza e Sketchfab 
    // Carrega os dois modelos e cria os quatro inimigos.
    async createEnemies() {
        try {
            const [ghost1, ghost2, enemyProjectile] = await Promise.all([
                this.loader.loadAsync('./assets/enemies/Ghost1.glb'),
                this.loader.loadAsync('./assets/enemies/Ghost2.glb'),
                this.loader.loadAsync('./assets/weapons/enemy_projectile.glb')
            ]);

            // Guarda o modelo-base para criar cópias dos projéteis.
            this.projectileTemplate = enemyProjectile.scene;

            // Configura o brilho emissivo do projétil.
            this.projectileTemplate.traverse(object => {
                if (!object.isMesh) return;

                const configurarMaterial = material => {
                    return new THREE.MeshStandardMaterial({
                        color: new THREE.Color(0x240046),
                        map: material.map,
                        emissive: 0x3C096C,
                        emissiveIntensity: 1.2,
                        roughness: 0.5,
                        metalness: 0.1
                    });
                };

                // Preserva todos os materiais, inclusive quando há vários.
                object.material = Array.isArray(object.material)
                    ? object.material.map(configurarMaterial)
                    : configurarMaterial(object.material);
            });

            const models = {
                Ghost1: ghost1.scene,
                Ghost2: ghost2.scene
            };

            this.enemyConfig.forEach(config => {
                const model = models[config.model].clone(true);

                this.createEnemy(model, config);
            });

         } catch (error) {
            console.error('Erro ao carregar os modelos dos inimigos:', error);
            throw error;
        }
    }

    // Projétil importando do Sketchfab
    // Cria uma cópia visual do projétil de energia dos inimigos.
    createProjectileVisual() {
        if (!this.projectileTemplate) {
            console.error('Modelo do projétil não foi carregado.');
            return null;
        }

        // Cria uma cópia independente do modelo-base.
        const projectile = this.projectileTemplate.clone(true);

        // Calcula as dimensões originais do modelo.
        const box = new THREE.Box3().setFromObject(projectile);
        const size = new THREE.Vector3();
        box.getSize(size);

        const maiorDimensao = Math.max(size.x, size.y, size.z);

        // Ajusta o tamanho máximo para aproximadamente 0,7 unidade.
        if (maiorDimensao > 0) {
            projectile.scale.multiplyScalar(0.7 / maiorDimensao);
        }

        // Adiciona uma luz violeta para reforçar o efeito de energia.
        const projectileLight = new THREE.PointLight(
            0x5A189A,
            1.5,
            4
        );

        projectileLight.castShadow = false;

        // Posiciona a luz no centro do modelo.
        const center = new THREE.Vector3();
        box.getCenter(center);
        projectileLight.position.copy(center);

        projectile.add(projectileLight);

        return projectile;
    }

    // Cria e dispara um projétil na direção do jogador.
    shootProjectile(enemy) {
        const projectile = this.createProjectileVisual();

        if (!projectile) return;

        // O projétil sai do centro do corpo do inimigo.
        const projectilePosition = new THREE.Vector3(0, this.enemyHeight / 2, 0);
        enemy.group.localToWorld(projectilePosition);

        projectile.position.copy(projectilePosition);

        // Define um ponto de mira abaixo da câmera, na direção do escudo.
        const targetPosition = this.playerPosition.clone();
        targetPosition.y -= 1.0;

        const direction = new THREE.Vector3()
            .subVectors(targetPosition, projectilePosition)
            .normalize();

        // Guarda a velocidade e a distância percorrida.
        projectile.userData.velocity = direction.multiplyScalar(
            this.projectileSpeed
        );

        projectile.userData.distanceTraveled = 0;

        this.projectiles.push(projectile);
        this.scene.add(projectile);

        if (this.onEnemyShoot) {
            this.onEnemyShoot(enemy);
        }
    }

    // Aplica dano à vida do jogador.
    takePlayerDamage(shieldBlocked = false) {
        if (this.playerDead || this.invincibilityActive) return;

        // Com o escudo ativo o dano é de 1%; sem ele, 10%.
        const damage = shieldBlocked ? 1 : 10;

        if (this.onPlayerHit) {
            this.onPlayerHit(shieldBlocked);
        }

        this.playerHealth = Math.max(0, this.playerHealth - damage);

        if (this.playerHealth <= 0) {
            this.playerDead = true;
        }

        if (this.onPlayerDamage) {
            this.onPlayerDamage(this.playerHealth);
        }
    }

    // Ativa ou desativa a invencibilidade do jogador.
    toggleInvincibility() {
        if (this.playerDead) return;

        if (!this.invincibilityActive) {
            // Guarda a vida atual antes de ativar a invencibilidade.
            this.savedPlayerHealth = this.playerHealth;
            this.invincibilityActive = true;

        } else {
            // Restaura exatamente a vida que existia antes da ativação.
            this.playerHealth = this.savedPlayerHealth;
            this.savedPlayerHealth = null;
            this.invincibilityActive = false;

            // Atualiza a barra de vida.
            if (this.onPlayerDamage) {
                this.onPlayerDamage(this.playerHealth);
            }
        }

        // Informa a interface sobre a mudança de estado.
        if (this.onInvincibilityChange) {
            this.onInvincibilityChange(this.invincibilityActive);
        }
    }

    updateProjectiles(delta) {
        const shield = this.weaponSystem?.shieldActive
            ? this.weaponSystem.shield
            : null;

        if (shield) {
            this.camera.updateMatrixWorld(true);
            shield.updateMatrixWorld(true);
        }

        // Atualiza a posição real do jogador.
        const playerPosition = this.playerController
            ? this.playerController.getPlayerPosition()
            : this.playerPosition;

        // Área aproximada de colisão do corpo do jogador.
        const playerBox = new THREE.Box3(
            new THREE.Vector3(
                playerPosition.x - 0.5,
                playerPosition.y - 0.5,
                playerPosition.z - 0.5
            ),
            new THREE.Vector3(
                playerPosition.x + 0.5,
                playerPosition.y + 1.5,
                playerPosition.z + 0.5
            )
        );

        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            const projectile = this.projectiles[i];
            const velocity = projectile.userData.velocity;
            const distance = velocity.length() * delta;

            // O projétil para ao atingir paredes, portas, chão ou árvores.
            this.rayDirection.copy(velocity).normalize();
            if (this.isBlocked(projectile.position, this.rayDirection, distance)) {
                this.scene.remove(projectile);
                this.projectiles.splice(i, 1);
                continue;
            }

            // Primeiro verifica a colisão com o escudo.
            if (shield && shield.visible) {
                const shieldBox = new THREE.Box3().setFromObject(shield);
                shieldBox.expandByScalar(0.35);

                const direction = velocity.clone().normalize();
                const ray = new THREE.Ray(projectile.position, direction);
                const collisionPoint = new THREE.Vector3();
                const hit = ray.intersectBox(shieldBox, collisionPoint);

                if (hit !== null) {
                    const hitDistance = projectile.position.distanceTo(collisionPoint);

                    if (hitDistance <= distance) {
                        // O escudo bloqueou o disparo: apenas 1% de dano.
                        this.takePlayerDamage(true);

                        this.scene.remove(projectile);
                        this.projectiles.splice(i, 1);
                        continue;
                    }
                }
            }

            // Avança o projétil.
            projectile.position.addScaledVector(velocity, delta);
            projectile.userData.distanceTraveled += distance;

            // Verifica se atingiu o jogador.
            const projectileBox = new THREE.Box3().setFromObject(projectile);

            if (projectileBox.intersectsBox(playerBox)) {
                // Impacto no corpo: com o escudo ativo o dano também é de 1%,
                // como pede o enunciado, mesmo que o tiro venha de lado ou de trás.
                this.takePlayerDamage(Boolean(shield));

                this.scene.remove(projectile);
                this.projectiles.splice(i, 1);
                continue;
            }

            // Remove projéteis que percorreram a distância máxima.
            if (projectile.userData.distanceTraveled >= this.projectileMaxDistance) {
                this.scene.remove(projectile);
                this.projectiles.splice(i, 1);
            }
        }
    }

    createEnemy(model, config) {
        const group = new THREE.Group();

        // Materiais Lambert independentes para o fade de cada inimigo.
        configureMeshes(model, true);

        // Ajusta o tamanho do modelo para a altura definida em enemyHeight.
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        box.getSize(size);

        const alturaDesejada = this.enemyHeight;

        if (size.y > 0) {
            const escala = alturaDesejada / size.y;
            model.scale.multiplyScalar(escala);
        }

        // Centraliza o modelo horizontalmente e posiciona sua base no chão.
        const adjustedBox = new THREE.Box3().setFromObject(model);
        const center = new THREE.Vector3();
        adjustedBox.getCenter(center);

        model.position.x -= center.x;
        model.position.z -= center.z;
        model.position.y -= adjustedBox.min.y;

        group.add(model);
        group.position.copy(config.position);

        group.rotation.y = config.rotation || 0;

        const enemy = {
            group,
            model,
            health: config.health,
            maxHealth: config.health,
            alive: true,
            dying: false,
            fadeElapsed: 0,
            meshes: [],
            light: null,
            healthBar: null,

            // Dados utilizados para o movimento do inimigo.
            initialPosition: config.position.clone(),
            movementPhase: Math.random() * Math.PI * 2,
            movementRadius: 1.5,
            movementRadiusZ: config.movementRadiusZ ?? 1.5,
            movementSpeed: 0.8,
            movementHeightOffset: config.model === 'Ghost2' ? 0.2 : 0,
            initialRotation: config.rotation || 0,

            // Dados utilizados para a perseguição do jogador.
            chaseOrigin: new THREE.Vector3(),
            isChasing: false,
            isReturning: false,
            chaseSpeed: 4,
            
            // Parâmetros para acompanhar a posição do jogador.
            turnRadius: 20,
            turnSpeed: 5,
            turnRotationOffset: config.model === 'Ghost1'
                ? -Math.PI
                : -Math.PI / 2,
            
            // Dados utilizados para controlar os disparos.
            shootCooldown: Math.random() * 1.5,

            // Linha de visão até o jogador, atualizada a cada sightInterval.
            seesPlayer: false,
            sightTimer: Math.random() * this.sightInterval,

            // Pontos por onde o inimigo passou na perseguição, usados no retorno.
            chasePath: []
        };

        // Identifica os meshes para descobrir qual inimigo foi atingido.
        model.traverse(object => {
            if (!object.isMesh) return;

            object.userData.enemy = enemy;
            enemy.meshes.push(object);
        });

        // Luz pontual individual de cada inimigo.
        const light = new THREE.PointLight(0x5A189A, this.enemyLightIntensity, 12);
        light.castShadow = false;
        light.position.set(0, alturaDesejada * 0.5, 0);
        group.add(light);

        enemy.light = light;

        // Barra de vida posicionada acima do inimigo.
        enemy.healthBar = this.createHealthBar();

        enemy.healthBar.position.set(
            0,
            alturaDesejada + 0.8,
            0
        );

        group.add(enemy.healthBar);

        this.updateHealthBar(enemy);

        this.enemies.push(enemy);
        group.visible = this.isNight;
        this.scene.add(group);
    }

    setNightMode(isNight) {
        this.isNight = Boolean(isNight);

        this.enemies.forEach(enemy => {
            enemy.group.visible = this.isNight && (enemy.alive || enemy.dying);
        });

        // Remove os projéteis que ainda estiverem na cena quando amanhecer.
        if (!this.isNight) {
            this.projectiles.forEach(projectile => {
                this.scene.remove(projectile);
            });

            this.projectiles = [];
        }
    }

    // Cria a barra de vida usando uma textura Canvas.
    createHealthBar() {
        const canvas = document.createElement('canvas');

        canvas.width = 256;
        canvas.height = 48;

        const texture = new THREE.CanvasTexture(canvas);

        const material = new THREE.SpriteMaterial({
            map: texture,
            transparent: true,
            depthTest: true
        });

        const sprite = new THREE.Sprite(material);

        sprite.scale.set(3, 0.56, 1);

        sprite.userData.canvas = canvas;

        return sprite;
    }

    updateHealthBar(enemy) {
        const canvas = enemy.healthBar.userData.canvas;
        const context = canvas.getContext('2d');

        const percentual = Math.max(
            0,
            enemy.health / enemy.maxHealth
        );

        context.clearRect(0, 0, canvas.width, canvas.height);

        // Fundo da barra.
        context.fillStyle = '#222222';
        context.fillRect(0, 0, 256, 48);

        // Preenchimento proporcional à vida restante.
        if (percentual > 0.5) {
            context.fillStyle = '#36cc55';
        } else if (percentual > 0.25) {
            context.fillStyle = '#e6c42e';
        } else {
            context.fillStyle = '#e33b32';
        }

        context.fillRect(4, 4, 248 * percentual, 40);

        // Contorno.
        context.strokeStyle = '#ffffff';
        context.lineWidth = 4;
        context.strokeRect(2, 2, 252, 44);

        enemy.healthBar.material.map.needsUpdate = true;
    }

    // Recebe o objeto atingido pelo disparo e aplica dano.
    handleHit(hit) {
        if (!hit || !this.isNight) return false;

        // Aceita tanto uma interseção do Raycaster quanto um objeto 3D.
        let object = hit.object || hit;

        let enemy = null;

        // Procura o inimigo no objeto atingido ou em seus pais.
        while (object) {
            if (object.userData && object.userData.enemy) {
                enemy = object.userData.enemy;
                break;
            }

            object = object.parent;
        }

        if (!enemy || !enemy.alive || enemy.dying) {
            return false;
        }

        enemy.health--;

        this.updateHealthBar(enemy);

        // O golpe final toca só o som de morte (em killEnemy).
        if (enemy.health <= 0) {
            this.killEnemy(enemy);
        } else if (this.onEnemyHit) {
            this.onEnemyHit(enemy);
        }

        return true;
    }

    // Cria o cristal do inimigo "slot" no local onde ele morreu.
    createKey(position, slot) {
        const key = createKeyVisual(CRYSTAL_COLORS[slot]);
        key.userData.slot = slot;
        key.position.copy(position);
        key.position.y += 0.5;
        key.visible = this.keysVisible;
        this.scene.add(key);
        this.keys.push(key);
    }

    setKeysVisible(visible) {
        this.keysVisible = visible;
        this.keys.forEach(key => {
            key.visible = visible;
        });
    }

    removeKey(index) {
        const key = this.keys[index];
        this.scene.remove(key);
        key.geometry.dispose();
        key.material.dispose();
        key.traverse(object => {
            if (object.isLight) object.dispose();
        });
        this.keys.splice(index, 1);
    }
    
    // Inicia a morte do inimigo.
    killEnemy(enemy) {
        enemy.alive = false;
        enemy.dying = true;
        enemy.fadeElapsed = 0;

        // O inimigo deixa de receber colisões.
        enemy.meshes.forEach(mesh => {
            mesh.userData.enemy = null;
        });

        // Cria uma chave no local onde o inimigo morreu.
        const deathPosition = new THREE.Vector3();
        enemy.group.getWorldPosition(deathPosition);
        this.createKey(deathPosition, this.enemies.indexOf(enemy));

        if (this.onEnemyDeath) {
            this.onEnemyDeath(enemy);
        }
    }

    // Verifica se algum obstáculo do cenário corta o segmento que sai de
    // "origin" na direção "direction" (normalizada) e tem tamanho "distance".
    isBlocked(origin, direction, distance) {
        if (!this.getObstacles || distance <= 0) return false;

        this.raycaster.set(origin, direction);
        this.raycaster.far = distance;

        return this.raycaster.intersectObjects(this.getObstacles(), true).length > 0;
    }

    // Centro do corpo do inimigo: mesma altura de onde saem os projéteis.
    getEnemyCenter(enemy, target) {
        target.copy(enemy.group.position);
        target.y += this.enemyHeight / 2;
        return target;
    }

    // O inimigo enxerga o jogador se nenhuma parede estiver entre os dois.
    hasLineOfSight(enemy) {
        const origin = this.getEnemyCenter(enemy, this.rayOrigin);

        // Mira na altura dos olhos: objetos baixos, como os pedestais,
        // não escondem o jogador.
        this.rayDirection.copy(this.playerPosition).sub(origin);

        const distance = this.rayDirection.length();
        if (distance === 0) return true;

        this.rayDirection.divideScalar(distance);
        return !this.isBlocked(origin, this.rayDirection, distance);
    }

    // O inimigo pode avançar "distance" na direção horizontal "direction"
    // se não houver parede à frente e houver piso embaixo da nova posição.
    // O piso impede, por exemplo, que o fantasma do adarve saia flutuando.
    canMove(enemy, direction, distance) {
        const center = this.getEnemyCenter(enemy, this.rayOrigin);

        if (this.isBlocked(center, direction, distance + this.enemyRadius)) {
            return false;
        }

        // Procura o piso um pouco à frente do centro, para o corpo não
        // ficar pendurado na borda.
        center.addScaledVector(direction, distance + this.enemyRadius / 2);
        return this.isBlocked(center, this.down, this.floorProbe);
    }

    // Move o inimigo na horizontal. Se o caminho direto estiver bloqueado,
    // tenta deslizar só em x ou só em z (por exemplo, ao longo do adarve).
    moveEnemy(enemy, direction, distance) {
        // Cada opção é [x, z, passo]. No deslize, o inimigo anda só a parte
        // do passo que cabe naquele eixo.
        const options = [
            [direction.x, direction.z, distance],
            [Math.sign(direction.x), 0, distance * Math.abs(direction.x)],
            [0, Math.sign(direction.z), distance * Math.abs(direction.z)]
        ];

        for (const [x, z, step] of options) {
            if (x === 0 && z === 0) continue;
            if (step < 0.001) continue;

            this.slideDirection.set(x, 0, z);
            if (this.canMove(enemy, this.slideDirection, step)) {
                enemy.group.position.addScaledVector(this.slideDirection, step);
                return true;
            }
        }

        return false;
    }

    // Posições dos inimigos que estão andando (perseguindo ou voltando).
    // O main.js usa essas posições para abrir as portas para os fantasmas.
    getMovingEnemyPositions() {
        if (!this.isNight) return [];

        return this.enemies
            .filter(enemy => enemy.alive && !enemy.dying
                && (enemy.isChasing || enemy.isReturning))
            .map(enemy => enemy.group.position);
    }

    // Último ponto guardado do caminho da perseguição. Sem pontos, é a
    // posição onde a perseguição começou.
    getLastPathPoint(enemy) {
        const path = enemy.chasePath;
        if (path.length === 0) return enemy.chaseOrigin;
        return path[path.length - 1];
    }

    // Guarda um ponto a cada unidade percorrida durante a perseguição.
    recordChasePath(enemy) {
        const last = this.getLastPathPoint(enemy);
        const position = enemy.group.position;

        if (Math.hypot(position.x - last.x, position.z - last.z) >= 1) {
            enemy.chasePath.push(position.clone());
        }
    }

    // Um passo do retorno: refaz de trás para frente o caminho da
    // perseguição. Cada passo é validado, então, se uma porta ainda estiver
    // fechando ou abrindo, o fantasma espera. Retorna true quando o inimigo
    // chegou à posição onde começou a perseguir.
    stepReturn(enemy, delta) {
        const destino = this.getLastPathPoint(enemy);
        const position = enemy.group.position;

        this.enemyDirection.set(destino.x - position.x, 0, destino.z - position.z);
        const distancia = this.enemyDirection.length();
        const movimento = enemy.chaseSpeed * delta;

        // Ainda longe do ponto: anda um passo na direção dele.
        if (distancia > movimento) {
            this.enemyDirection.normalize();
            if (this.canMove(enemy, this.enemyDirection, movimento)) {
                position.addScaledVector(this.enemyDirection, movimento);
            }
            return false;
        }

        // Sem pontos no caminho: chegou à origem da perseguição.
        if (enemy.chasePath.length === 0) return true;

        // Chegou a um ponto intermediário: encaixa nele e passa ao anterior.
        let livre = true;
        if (distancia > 0.001) {
            this.enemyDirection.normalize();
            livre = this.canMove(enemy, this.enemyDirection, distancia);
        }

        if (livre) {
            position.x = destino.x;
            position.z = destino.z;
            enemy.chasePath.pop();
        }
        return false;
    }

    // Retorna os meshes dos inimigos que ainda podem receber disparos.
    getCollidableObjects() {
        const objects = [];
        if (!this.isNight) return objects;

        this.enemies.forEach(enemy => {
            if (!enemy.alive || enemy.dying) return;

            objects.push(...enemy.meshes);
        });

        return objects;
    }

    // Atualiza o movimento, a rotação e o desaparecimento dos inimigos eliminados.
    update(delta) {
        this.elapsedTime += delta;

        if (this.playerController) {
            this.playerPosition.copy(this.playerController.getPlayerPosition());
        } else {
            this.camera.getWorldPosition(this.playerPosition);
        }

        // Atualiza os projéteis que já foram disparados.
        this.updateProjectiles(delta);

        this.enemies.forEach(enemy => {

            // Movimenta os inimigos vivos durante a noite.
            if (this.isNight && enemy.alive && !enemy.dying) {

                const time = this.elapsedTime * enemy.movementSpeed
                    + enemy.movementPhase;

                // Calcula a distância horizontal entre o inimigo e o jogador.
                this.enemyDirection.set(
                    this.playerPosition.x - enemy.group.position.x,
                    0,
                    this.playerPosition.z - enemy.group.position.z
                );

                let distancia = this.enemyDirection.length();

                // Atualiza a linha de visão somente com o jogador por perto.
                enemy.sightTimer -= delta;
                if (enemy.sightTimer <= 0) {
                    enemy.sightTimer = this.sightInterval;
                    enemy.seesPlayer = distancia <= enemy.turnRadius
                        && this.hasLineOfSight(enemy);
                }

                // O jogador só é percebido se estiver perto e visível.
                const jogadorPercebido =
                    distancia <= enemy.turnRadius && enemy.seesPlayer;

                // Começa a perseguir quando o jogador é percebido.
                if (!enemy.isChasing && !enemy.isReturning && jogadorPercebido) {
                    enemy.isChasing = true;
                    enemy.chaseOrigin.copy(enemy.group.position);
                    enemy.chasePath.length = 0;
                }

                // Quando o jogador se afasta ou some atrás de uma parede, inicia o retorno.
                if (enemy.isChasing && !jogadorPercebido) {
                    enemy.isChasing = false;
                    enemy.isReturning = true;
                }

                // Se o jogador for percebido novamente durante o retorno,
                // o inimigo volta a persegui-lo sem perder a posição de origem.
                if (enemy.isReturning && jogadorPercebido) {
                    enemy.isReturning = false;
                    enemy.isChasing = true;
                }

                if (enemy.isChasing) {

                    // Avança em direção ao jogador, mantendo uma distância mínima.
                    this.enemyDirection.normalize();

                    const distanciaAtaque = 8.0;
                    const deslocamento = Math.max(0, distancia - distanciaAtaque);

                    const movimento = Math.min(
                        enemy.chaseSpeed * delta,
                        deslocamento
                    );

                    // Só avança sem atravessar paredes e sem sair do piso.
                    if (movimento > 0 &&
                        this.moveEnemy(enemy, this.enemyDirection, movimento)) {
                        this.recordChasePath(enemy);
                    }

                    // Mantém a animação vertical do inimigo.
                    enemy.group.position.y =
                        enemy.initialPosition.y
                        + enemy.movementHeightOffset
                        + (0.1 + (Math.sin(time * 2) + 1) * 0.15);

                } else if (enemy.isReturning) {

                    // Mantém a animação vertical também durante o retorno.
                    enemy.group.position.y =
                        enemy.initialPosition.y
                        + enemy.movementHeightOffset
                        + (0.1 + (Math.sin(time * 2) + 1) * 0.15);

                    // Volta pelo caminho da perseguição (ver stepReturn).
                    const chegou = this.stepReturn(enemy, delta);

                    if (chegou) {

                        // Chegou à posição original.
                        enemy.group.position.copy(enemy.chaseOrigin);

                        enemy.isReturning = false;

                        // Ajusta a fase para retomar o movimento circular
                        // sem dar um salto na posição.
                        const deslocamentoX =
                            (enemy.chaseOrigin.x - enemy.initialPosition.x)
                            / enemy.movementRadius;

                        const deslocamentoZ =
                            (enemy.chaseOrigin.z - enemy.initialPosition.z)
                            / enemy.movementRadiusZ;

                        const angulo = Math.atan2(
                            deslocamentoZ,
                            deslocamentoX
                        );

                        enemy.movementPhase =
                            angulo - this.elapsedTime * enemy.movementSpeed;
                    }

                } else {

                    // Movimento circular original.
                    enemy.group.position.x =
                        enemy.initialPosition.x
                        + Math.cos(time) * enemy.movementRadius;

                    enemy.group.position.z =
                        enemy.initialPosition.z
                        + Math.sin(time) * enemy.movementRadiusZ;

                    // Oscilação vertical original.
                    enemy.group.position.y =
                        enemy.initialPosition.y
                        + enemy.movementHeightOffset
                        + (0.1 + (Math.sin(time * 2) + 1) * 0.15);
                }

                // Recalcula a direção e a distância após o movimento.
                this.enemyDirection.set(
                    this.playerPosition.x - enemy.group.position.x,
                    0,
                    this.playerPosition.z - enemy.group.position.z
                );

                distancia = this.enemyDirection.length();

                // Define a orientação desejada.
                let rotacaoAlvo = enemy.initialRotation;

                // Só se vira para o jogador quando consegue vê-lo.
                if (distancia <= enemy.turnRadius && enemy.seesPlayer) {
                    rotacaoAlvo = Math.atan2(
                        this.enemyDirection.x,
                        this.enemyDirection.z
                    ) + enemy.turnRotationOffset;
                }

                // Calcula a menor diferença angular.
                const diferencaAngular = Math.atan2(
                    Math.sin(rotacaoAlvo - enemy.group.rotation.y),
                    Math.cos(rotacaoAlvo - enemy.group.rotation.y)
                );

                // Gira suavemente em direção ao jogador.
                enemy.group.rotation.y +=
                    diferencaAngular * Math.min(1, enemy.turnSpeed * delta);

                // Mantém o sistema original de disparos.
                enemy.shootCooldown -= delta;

                if (
                    distancia <= this.shootRadius &&
                    enemy.seesPlayer &&
                    // Só atira quando já está virado para o jogador.
                    Math.abs(diferencaAngular) <= this.shootAngleTolerance &&
                    enemy.shootCooldown <= 0
                ) {
                    this.shootProjectile(enemy);
                    enemy.shootCooldown = this.shootInterval;
                }
            }

            // Mantém o sistema original de desaparecimento dos inimigos.
            if (!enemy.dying) return;

            enemy.fadeElapsed += delta;

            const opacity = Math.max(
                0,
                1 - enemy.fadeElapsed / this.fadeDuration
            );

            enemy.model.traverse(object => {
                if (!object.isMesh) return;

                const materials = Array.isArray(object.material)
                    ? object.material
                    : [object.material];

                materials.forEach(material => {
                    material.transparent = true;
                    material.opacity = opacity;
                    material.depthWrite = opacity >= 1;
                });
            });

            // Apaga gradualmente a luz e a barra de vida.
            enemy.light.intensity = this.enemyLightIntensity * opacity;
            enemy.healthBar.material.opacity = opacity;

            if (opacity <= 0) {
                this.scene.remove(enemy.group);

                enemy.group.traverse(object => {
                    if (object.isMesh) {
                        const materials = Array.isArray(object.material)
                            ? object.material
                            : [object.material];

                        materials.forEach(material => material.dispose());
                        // A geometria é compartilhada com o outro clone vivo.
                    }

                    if (object.isSprite && object.material.map) {
                        object.material.map.dispose();
                        object.material.dispose();
                    }
                });

                enemy.group.clear();
                enemy.dying = false;
            }
        });
    }
}
