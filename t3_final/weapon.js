import * as THREE from 'three';
import { GLTFLoader } from './build/jsm/loaders/GLTFLoader.js';
import { configureMeshes } from './lighting.js';

// Ordem de desenho da arma: depois de todo o cenário (ver drawWeaponOnTop).
const WEAPON_ORDER = 1000;

export class WeaponSystem {
    constructor(camera, scene) {
        this.camera = camera;
        this.scene = scene;

        this.projectiles = [];
        this.projectileSpeed = 65.0;
        this.maxDistance = 150.0;

        // Tempo mínimo entre dois disparos consecutivos (em segundos).
        this.reloadDuration = 0.7;
        this.cooldownRemaining = 0;

        this.weaponReady = false;
        this.getAimTargets = null;
        // Avisa cada disparo efetivo da besta, para tocar o som.
        this.onShoot = null;
        
        this.shieldActive = false;

        // Controle da animação de transição entre besta e escudo.
        this.shieldTransitionProgress = 0;
        this.shieldTransitionTarget = 0;
        this.shieldTransitionDuration = 0.3;
        this.shieldTransitionOffset = 0.8;

        // Permite ao main.js aguardar o carregamento completo da arma.
        this.ready = this.createWeapon();

        this.initEvents();
    }

    // Besta do Sketchfab e flecha Arrow, de Quaternius (Poly Pizza, CC0).
    async createWeapon() {
        this.weaponGroup = new THREE.Group();
        this.camera.add(this.weaponGroup);

        const loader = new GLTFLoader();

        try {
            const [crossbow, arrow, shield] = await Promise.all([
                loader.loadAsync('assets/weapons/medieval_crossbow.glb'),
                loader.loadAsync('assets/weapons/bolt_crossbow.glb'),
                loader.loadAsync('assets/weapons/shield.glb')
            ]);
            this.prepareBoltModel(arrow.scene);
            this.crossbow = crossbow.scene;
            configureMeshes(this.crossbow, true);
            this.crossbow.rotation.y = Math.PI / 2;

            // Calcula as dimensões originais do modelo.
            const box = new THREE.Box3().setFromObject(this.crossbow);
            const size = box.getSize(new THREE.Vector3());
            const center = box.getCenter(new THREE.Vector3());

            // Redimensiona o modelo para um tamanho adequado à câmera.
            const maxDimension = Math.max(size.x, size.y, size.z);
            const escala = 0.95 / maxDimension;

            this.crossbow.scale.setScalar(escala);

            // Posiciona e centraliza a besta na visão em primeira pessoa (FPS).
            this.crossbow.position.set(
                -center.x * escala,
                -center.y * escala - 0.25,
                -center.z * escala - 0.45
            );

            this.weaponGroup.add(this.crossbow);

            // A besta começa visível.
            this.crossbow.visible = true;

            // Guarda a posição original da besta para a animação.
            this.crossbowBasePosition = this.crossbow.position.clone();

            // Carrega o escudo para visualização temporária.
            this.shield = shield.scene;
            configureMeshes(this.shield, true);
            this.applyWoodTexture(this.shield);

            // Escala inicial do escudo.
            const shieldBox = new THREE.Box3().setFromObject(this.shield);
            const shieldSize = shieldBox.getSize(new THREE.Vector3());
            const shieldMaxDimension = Math.max(
                shieldSize.x,
                shieldSize.y,
                shieldSize.z
            );

            this.shield.scale.setScalar(0.8 / shieldMaxDimension);

            // Posicionamento inicial na visão em primeira pessoa.
            // Sem giro: o jogador vê a parte interna do escudo, de madeira,
            // e a face de aço fica voltada para os inimigos.
            this.shield.position.set(0, -0.4, -0.8);

            this.weaponGroup.add(this.shield);

            // Guarda a posição original do escudo.
            this.shieldBasePosition = this.shield.position.clone();

            // Começa com o escudo abaixo da tela.
            this.shield.position.y -= this.shieldTransitionOffset;
            this.shield.visible = false;

            // Prepara a primeira flecha após carregar os dois modelos.
            this.reloadBolt();

            this.drawWeaponOnTop();

            this.weaponReady = true;

        } catch (error) {
            console.error('Erro ao carregar a besta, o dardo ou o escudo:', error);
            throw error;
        }
    }

    // Aplica a textura de madeira nas partes de madeira do escudo e do dardo
    // (os dois modelos são do mesmo pacote e usam os mesmos nomes de material).
    // Eles não têm coordenadas de textura, então elas são geradas projetando
    // cada vértice no plano X e Z locais: a face do escudo e o comprimento do dardo.
    applyWoodTexture(model) {
        const wood = new THREE.TextureLoader().load('assets/textures/wood.png');
        wood.colorSpace = THREE.SRGBColorSpace;
        wood.wrapS = wood.wrapT = THREE.RepeatWrapping;

        model.traverse(child => {
            if (!child.isMesh || !/wood/i.test(child.material.name)) return;

            const geometry = child.geometry;
            geometry.computeBoundingBox();
            const { min, max } = geometry.boundingBox;
            const position = geometry.attributes.position;
            const uv = new Float32Array(position.count * 2);

            for (let i = 0; i < position.count; i++) {
                uv[i * 2] = (position.getX(i) - min.x) / (max.x - min.x);
                uv[i * 2 + 1] = (position.getZ(i) - min.z) / (max.z - min.z);
            }
            geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));

            // As cores originais são muito escuras e apagariam a textura.
            child.material.map = wood;
            child.material.needsUpdate = true;
            // A madeira escura continua mais escura que a clara.
            if (/dark/i.test(child.material.name)) {
                child.material.color.setScalar(0.55);
            } else {
                child.material.color.setScalar(1);
            }
        });
    }

    // O jogador tem só 0,3 de raio, mas a besta vai até ~0,9 à frente da
    // câmera: encostado numa parede, porta ou fantasma, a arma entraria nele.
    // Por isso a besta, o dardo carregado e o escudo são desenhados por último
    // e por cima do cenário, como nos jogos em primeira pessoa:
    //  1. os grupos da arma têm renderOrder alto, então vêm depois de todo o resto;
    //  2. uma malha invisível, a primeira do grupo, apaga a profundidade (z-buffer)
    //     do cenário logo antes da arma ser desenhada.
    drawWeaponOnTop() {
        this.setDrawOrder(this.weaponGroup, WEAPON_ORDER);

        const depthReset = new THREE.Mesh(
            new THREE.PlaneGeometry(0.001, 0.001),
            new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, transparent: true })
        );
        depthReset.renderOrder = -1;          // primeira dentro do grupo da arma
        depthReset.frustumCulled = false;
        depthReset.position.z = -0.5;
        depthReset.onBeforeRender = (renderer, scene, camera) => {
            // Só na câmera do jogador (o reflexo da água usa outra câmera).
            if (camera === this.camera) renderer.clearDepth();
        };
        this.weaponGroup.add(depthReset);
    }

    // Define a ordem de desenho de um objeto da arma.
    // - No three.js cada Group dá a ordem dos seus filhos, então ela é posta
    //   em todos os grupos (o modelo glTF também é um Group).
    // - Os transparentes são desenhados depois de todos os opacos. Marcando a
    //   arma como transparente (com opacidade 1, sem mudar a aparência), ela
    //   fica depois também da água, do fogo e dos fantasmas.
    setDrawOrder(object, order) {
        object.traverse(child => {
            if (child.isGroup) child.renderOrder = order;
            if (!child.isMesh) return;

            let materials = child.material;
            if (!Array.isArray(materials)) materials = [materials];
            materials.forEach(material => { material.transparent = true; });
        });
    }

    prepareBoltModel(model) {
        configureMeshes(model, true);
        this.applyWoodTexture(model);
        // O modelo original aponta para +Y; o disparo usa -Z.
        model.rotation.x = -Math.PI / 2;
        const bounds = new THREE.Box3().setFromObject(model);
        const size = bounds.getSize(new THREE.Vector3());
        const center = bounds.getCenter(new THREE.Vector3());
        const scale = 0.4 / size.z;
        model.scale.setScalar(scale);
        model.position.copy(center).multiplyScalar(-scale);

        this.boltModel = new THREE.Group();
        this.boltModel.add(model);
    }

    reloadBolt() {
        if (this.loadedBolt) return;

        this.loadedBolt = this.createBoltMesh();

        // Avança o dardo sobre o trilho, à frente da corda do arco (-Z).
        this.loadedBolt.position.set(-0.00525, -0.16, -0.70);

        // Guarda a posição original para acompanhar a animação.
        this.loadedBoltBasePosition = this.loadedBolt.position.clone();

        this.loadedBolt.visible = !this.shieldActive;

        this.weaponGroup.add(this.loadedBolt);
        this.setDrawOrder(this.loadedBolt, WEAPON_ORDER);
    }

    createBoltMesh() {
        const dardo = this.boltModel.clone(true);
        // Cada disparo pode ser descartado sem afetar as próximas recargas.
        dardo.traverse(object => {
            if (!object.isMesh) return;
            object.geometry = object.geometry.clone();
            if (Array.isArray(object.material)) {
                object.material = object.material.map(material => material.clone());
            } else {
                object.material = object.material.clone();
            }
        });
        return dardo;
    }

    initEvents() {
        // Impede a abertura do menu de contexto do botão direito.
        document.addEventListener('contextmenu', (event) => {
            event.preventDefault();
        });

        // Detecta quando um botão do mouse é pressionado.
        document.addEventListener('mousedown', (event) => {
            // Botão esquerdo: dispara a besta.
            if (event.button === 0 && document.pointerLockElement) {
                this.shoot();
            }

            // Botão direito: ativa o escudo somente na câmera FPS.
            if (event.button === 2 && document.pointerLockElement) {
                this.setShieldActive(true);
            }
        });

        // Detecta quando o botão direito é solto.
        document.addEventListener('mouseup', (event) => {
            if (event.button === 2) {
                this.setShieldActive(false);
            }
        });

        // Garante que o escudo seja recolhido se a janela perder o foco.
        window.addEventListener('blur', () => {
            this.setShieldActive(false);
        });
    }

    // Escudo importado do Poly Pizza
    setShieldActive(active) {
        if (!this.weaponReady || !this.shield || !this.crossbow) {
            return;
        }

        this.shieldActive = active;
        this.shieldTransitionTarget = active ? 1 : 0;

        // Mantém os dois modelos visíveis durante a animação.
        this.crossbow.visible = true;
        this.shield.visible = true;
    }

    updateShieldTransition(delta) {
        if (
            !this.weaponReady ||
            !this.crossbow ||
            !this.shield
        ) {
            return;
        }

        // Aproxima o progresso do destino da animação.
        const step = delta / this.shieldTransitionDuration;

        if (this.shieldTransitionProgress < this.shieldTransitionTarget) {
            this.shieldTransitionProgress = Math.min(
                this.shieldTransitionTarget,
                this.shieldTransitionProgress + step
            );
        } else if (
            this.shieldTransitionProgress > this.shieldTransitionTarget
        ) {
            this.shieldTransitionProgress = Math.max(
                this.shieldTransitionTarget,
                this.shieldTransitionProgress - step
            );
        }

        // Suaviza o movimento usando smoothstep.
        const progress = this.shieldTransitionProgress;
        const smoothProgress = progress * progress * (3 - 2 * progress);

        const offset = this.shieldTransitionOffset * smoothProgress;

        // A besta desce quando o escudo é ativado.
        this.crossbow.position.copy(this.crossbowBasePosition);
        this.crossbow.position.y -= offset;

        // O escudo sobe quando é ativado.
        this.shield.position.copy(this.shieldBasePosition);
        this.shield.position.y -= this.shieldTransitionOffset * (1 - smoothProgress);

        // O dardo acompanha o movimento da besta.
        if (this.loadedBolt && this.loadedBoltBasePosition) {
            this.loadedBolt.position.copy(this.loadedBoltBasePosition);
            this.loadedBolt.position.y -= offset;
        }

        // Ao terminar a transição, esconde o equipamento inativo.
        if (progress === 1) {
            this.crossbow.visible = false;
            this.shield.visible = true;
        } else if (progress === 0) {
            this.crossbow.visible = true;
            this.shield.visible = false;
        }
    }

    shoot() {
        if (
            !this.weaponReady ||
            this.shieldActive ||
            this.shieldTransitionProgress > 0 ||
            this.cooldownRemaining > 0 ||
            !this.loadedBolt
        ) {
            return;
        }

        this.camera.updateMatrixWorld(true);
        this.weaponGroup.updateMatrixWorld(true);
        this.loadedBolt.updateMatrixWorld(true);

        let muzzlePoint = this.loadedBolt.getWorldPosition(new THREE.Vector3());

        const aimRay = new THREE.Raycaster();
        aimRay.setFromCamera(new THREE.Vector2(0, 0), this.camera);

        // Usa os mesmos alvos ativos da colisão: fantasmas diurnos e outros
        // projéteis não podem desviar a direção calculada pela mira.
        let sceneObjects = [];
        if (this.getAimTargets) {
            sceneObjects = this.getAimTargets();
        } else {
            this.scene.traverseVisible(object => {
                if (!object.isMesh) return;
                let parent = object;
                while (parent) {
                    if (parent === this.camera) return;
                    parent = parent.parent;
                }
                sceneObjects.push(object);
            });
        }
        this.scene.updateMatrixWorld(true);

        const aimHit = aimRay.intersectObjects(sceneObjects, true)[0];
        let targetPoint = aimRay.ray.at(this.maxDistance, new THREE.Vector3());
        if (aimHit) targetPoint = aimHit.point.clone();

        // Se a arma passou da parede, o disparo parte da câmera e encontra
        // o obstáculo normalmente, sem atravessá-lo nem voltar para trás.
        const cameraPoint = this.camera.getWorldPosition(new THREE.Vector3());
        const toMuzzle = muzzlePoint.clone().sub(cameraPoint);
        const distance = toMuzzle.length();
        const obstructionRay = new THREE.Raycaster(cameraPoint, toMuzzle.normalize(), 0, distance);
        const blocked = obstructionRay.intersectObjects(sceneObjects, true).length > 0;
        const toTarget = targetPoint.clone().sub(muzzlePoint);
        if (blocked || toTarget.dot(aimRay.ray.direction) <= 0) {
            muzzlePoint = cameraPoint;
        }

        const direction = targetPoint.sub(muzzlePoint).normalize();

        const projectile = this.loadedBolt;

        this.weaponGroup.remove(projectile);
        this.scene.add(projectile);
        // Fora da mão, o dardo volta à ordem normal e as paredes o escondem.
        this.setDrawOrder(projectile, 0);

        projectile.position.copy(muzzlePoint);

        projectile.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 0, -1),
            direction
        );

        this.projectiles.push({
            mesh: projectile,
            direction,
            distanceTraveled: 0
        });

        this.loadedBolt = null;
        this.cooldownRemaining = this.reloadDuration;

        if (this.onShoot) {
            this.onShoot();
        }
    }

    update(delta, collidableObjects = [], onHit = null) {
        if (!Number.isFinite(delta) || delta <= 0) return;

        // Atualiza a animação de transição entre a besta e o escudo.
        this.updateShieldTransition(delta);

        if (this.cooldownRemaining > 0) {
            this.cooldownRemaining = Math.max(
                0,
                this.cooldownRemaining - delta
            );
        }

        // Recarrega novo dardo após o cooldown
        if (
            this.weaponReady &&
            this.cooldownRemaining === 0 &&
            !this.loadedBolt
        ) {
            this.reloadBolt();
        }

        // Movimenta projéteis e checa colisão via Raycaster
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            const projectile = this.projectiles[i];
            const remaining = this.maxDistance - projectile.distanceTraveled;
            if (remaining <= 0) {
                this.removeProjectile(i);
                continue;
            }
            const step = Math.min(this.projectileSpeed * delta, remaining);

            const raycaster = new THREE.Raycaster(
                projectile.mesh.position,
                projectile.direction,
                0,
                step
            );

            const intersections = raycaster.intersectObjects(
                collidableObjects,
                true
            );

            if (intersections.length > 0) {
                if (typeof onHit === 'function') {
                    onHit(
                        intersections[0].object,
                        intersections[0],
                        projectile
                    );
                }

                this.removeProjectile(i);
                continue;
            }

            projectile.mesh.position.addScaledVector(
                projectile.direction,
                step
            );

            projectile.distanceTraveled += step;

            if (projectile.distanceTraveled >= this.maxDistance) {
                this.removeProjectile(i);
            }
        }
    }

    removeProjectile(index) {
        const projectile = this.projectiles[index];

        this.scene.remove(projectile.mesh);

        projectile.mesh.traverse((object) => {
            if (!object.isMesh) return;

            object.geometry?.dispose();

            if (Array.isArray(object.material)) {
                object.material.forEach(material => material.dispose());
            } else {
                object.material?.dispose();
            }
        });

        this.projectiles.splice(index, 1);
    }
}
