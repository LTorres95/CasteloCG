import * as THREE from 'three';
import { initRenderer, initCamera, InfoBox, onWindowResize } from './libs/util/util.js';
import { CameraController } from './camera.js';
import { WeaponSystem } from './weapon.js';
import { EnemySystem } from './enemy.js';
import { LightingSystem, createKeyVisual, CRYSTAL_COLORS } from './lighting.js';
import { createCastle } from './castle.js';
import { SoundSystem } from './sound.js';
import { SkySystem } from './sky.js';
import { TorchSystem } from './torch.js';

/* ==========================================================
   1.CONTROLE DA TELA DE CARREGAMENTO
   ========================================================== */

const loadingScreen = document.getElementById('loading-screen');
const loadingProgress = document.getElementById('loading-progress');
const loadingStatus = document.getElementById('loading-status');
const startButton = document.getElementById('start-button');

const loadingManager = THREE.DefaultLoadingManager;

let loadingFailed = false;
let gameStarted = false;

const loadingManagerReady = new Promise((resolve, reject) => {
  loadingManager.onProgress = (url, loaded, total) => {
    const percentage = Math.round((loaded / total) * 100);

    loadingProgress.style.width = `${percentage}%`;
    loadingStatus.textContent =
      `Carregando recursos... ${percentage}%`;
  };

  loadingManager.onLoad = () => {
    resolve();
  };

  loadingManager.onError = url => {
    loadingFailed = true;
    console.error('Erro ao carregar recurso:', url);
    reject(new Error(`Falha ao carregar o recurso: ${url}`));
  };
});

/* ==========================================================
   2. CENA E SISTEMAS
   ========================================================== */
const scene = new THREE.Scene();
const renderer = initRenderer();
const lighting = new LightingSystem(scene, renderer);
const sky = new SkySystem(scene);
const camera = initCamera(new THREE.Vector3(0, 40, 95));
camera.far = 200;
camera.updateProjectionMatrix();

const player = new CameraController(camera, renderer, scene);
const weapon = new WeaponSystem(camera, scene);
const enemies = new EnemySystem(scene, camera);
const sounds = new SoundSystem(camera);

// Sons do jogo: efeitos da Kenney (CC0, ver assets/sounds/creditos.txt) e a
// música de exemplo do repositório. Os posicionais saem de um objeto da cena.
// Música de fundo.
sounds.load('musica', 'assets/sounds/musica_castelo.mp3', { volume: 0.3, loop: true, music: true });
// Jogador
sounds.load('dano', 'assets/sounds/dano.ogg', { volume: 0.7 });                    // tiro no corpo
sounds.load('escudo', 'assets/sounds/escudo.ogg', { volume: 0.7 });                // tiro bloqueado pelo escudo
sounds.load('tiroBesta', 'assets/sounds/tiro_besta.ogg', { volume: 0.6 });         // disparo da besta
sounds.load('pegarCristal', 'assets/sounds/pegar_cristal.ogg', { volume: 0.7 });   // pegar um cristal
// Inimigos
sounds.load('fantasmaAtingido', 'assets/sounds/fantasma_atingido.ogg', { volume: 0.8, positional: true });
sounds.load('fantasmaTiro', 'assets/sounds/fantasma_tiro.ogg', { volume: 0.6, positional: true });
sounds.load('fantasmaMorte', 'assets/sounds/fantasma_morte.ogg', { volume: 0.8, positional: true });
// Sistema
sounds.load('porta', 'assets/sounds/porta.ogg', { volume: 0.7, positional: true });
sounds.load('portal', 'assets/sounds/portal.ogg', { volume: 0.7 });
sounds.load('cristalPedestal', 'assets/sounds/cristal_pedestal.ogg', { volume: 0.7 });
// Permite que o sistema de inimigos acesse a posição real do jogador.
enemies.playerController = player;
// Permite que os inimigos consultem o estado do escudo do jogador.
enemies.weaponSystem = weapon;

// Cria as construções do castelo e recebe os elementos necessários.
const {
  castle,
  terrain,
  water,
  doors,
  lidHinges,
  portalGlow,
  portalLight,
  pedestals,
  pedestalHeight,
  torchSpots,
  enemyPositions
} = createCastle(scene, lighting);

// Tochas com fogo e luz pontual nos pontos calculados pelo castelo.
const torches = new TorchSystem(scene, torchSpots);

window.addEventListener('resize', () => onWindowResize(camera, renderer));

// Aplica aos inimigos as posições calculadas pelas medidas do castelo.
const [enemyOnWall, enemyInHouseW, enemyInYard, enemyInHouseE] = enemies.enemyConfig;

enemyOnWall.position.copy(enemyPositions.enemyOnWall);
enemyInHouseW.position.copy(enemyPositions.enemyInHouseW);
enemyInHouseE.position.copy(enemyPositions.enemyInHouseE);
enemyInYard.position.copy(enemyPositions.enemyInYard);

enemies.setNightMode(lighting.isNight);

// Guarda a promessa para aguardar a criação dos inimigos.
const enemiesReady = enemies.createEnemies();

weapon.getAimTargets = () => [castle, terrain, ...enemies.getCollidableObjects()];
// Obstáculos que bloqueiam a visão, o movimento e os disparos dos inimigos.
enemies.getObstacles = () => [castle, terrain];

// Aguarda todos os recursos e a preparação dos modelos.
Promise.all([
  loadingManagerReady,
  weapon.ready,
  enemiesReady
])
  .then(() => {
    if (loadingFailed) {
      throw new Error('Um ou mais recursos não foram carregados.');
    }

    loadingProgress.style.width = '100%';
    loadingStatus.textContent = 'Todos os recursos foram carregados!';

    startButton.disabled = false;
    startButton.textContent = 'START';
  })
  .catch(error => {
    loadingFailed = true;

    console.error('Erro durante a inicialização do jogo:', error);

    loadingStatus.textContent =
      'Erro ao carregar o jogo. Verifique o console.';

    startButton.disabled = true;
    startButton.textContent = 'ERRO NO CARREGAMENTO';
  });

/* ==========================================================
   3. INTERFACE
   ========================================================== */
function hudBox(style) {
  const element = document.createElement('div');
  element.style.cssText = 'position:fixed;pointer-events:none;' + style;
  document.body.appendChild(element);
  return element;
}

const periodLabel = hudBox('top:12px;right:12px;padding:8px 12px;z-index:10;'
  + 'background:rgba(0,0,0,0.65);color:white;font:14px Arial');

const keyCounter = hudBox('top:55px;right:20px;padding:12px 20px;z-index:1000;border-radius:8px;'
  + 'background:rgba(0,0,0,0.7);color:#ffcc00;font-size:22px;font-weight:bold;white-space:pre-line');

// Barra visual de vida do jogador.
const healthContainer = hudBox(
  'bottom:25px;left:25px;width:220px;height:22px;'
  + 'background:rgba(0,0,0,0.75);border:2px solid white;'
  + 'border-radius:12px;overflow:hidden;z-index:1000;'
);

const healthFill = document.createElement('div');
healthFill.style.cssText =
  'width:100%;height:100%;background:#22cc55;'
  + 'border-radius:10px;transition:width 0.3s,background 0.3s;';

healthContainer.appendChild(healthFill);

// Indicador visual de invencibilidade.
const invincibilityLabel = hudBox(
  'bottom:25px;left:25px;width:220px;height:22px;'
  + 'background:rgba(180,0,0,0.95);'
  + 'color:white;font:bold 14px Arial;'
  + 'border:2px solid #ff5555;border-radius:12px;'
  + 'z-index:1001;display:none;'
  + 'align-items:center;justify-content:center;'
);

invincibilityLabel.textContent = 'INVENCIBILIDADE ATIVA';
invincibilityLabel.style.textAlign = 'center';

// Tela exibida quando o jogador morre.
const deathScreen = document.createElement('div');

deathScreen.style.cssText =
  'position:fixed;inset:0;'
  + 'display:none;flex-direction:column;'
  + 'align-items:center;justify-content:center;'
  + 'background:rgba(0,0,0,0.85);'
  + 'z-index:2000;pointer-events:auto;';

document.body.appendChild(deathScreen);

// Mensagem de morte.
const deathTitle = document.createElement('h1');

deathTitle.textContent = 'DERROTA: VOCÊ MORREU';

deathTitle.style.cssText =
  'color:#ff3333;font:bold 56px Arial;'
  + 'text-shadow:0 0 15px #ff0000;'
  + 'margin-bottom:30px;';

deathScreen.appendChild(deathTitle);

// Botão para reiniciar o jogo.
const restartButton = document.createElement('button');

restartButton.textContent = 'REINICIAR JOGO';

restartButton.style.cssText =
  'padding:15px 30px;'
  + 'font:bold 20px Arial;'
  + 'color:white;background:#bb2222;'
  + 'border:2px solid #ff5555;'
  + 'border-radius:8px;cursor:pointer;';

restartButton.addEventListener('click', () => {
  window.location.reload();
});

deathScreen.appendChild(restartButton);

// Tela exibida quando o jogador conclui o jogo.
const victoryScreen = document.createElement('div');

victoryScreen.style.cssText =
  'position:fixed;inset:0;'
  + 'display:none;flex-direction:column;'
  + 'align-items:center;justify-content:center;'
  + 'background:rgba(0,0,0,0.85);'
  + 'z-index:2000;pointer-events:auto;';

document.body.appendChild(victoryScreen);

// Mensagem de vitória.
const victoryTitle = document.createElement('h1');

victoryTitle.textContent = 'VITÓRIA: VOCÊ CONCLUIU O JOGO!';

victoryTitle.style.cssText =
  'color:#22cc55;font:bold 42px Arial;'
  + 'text-shadow:0 0 15px #22ff55;'
  + 'margin-bottom:30px;text-align:center;';

victoryScreen.appendChild(victoryTitle);

// Botão para reiniciar após a vitória.
const victoryRestartButton = document.createElement('button');

victoryRestartButton.textContent = 'REINICIAR JOGO';

victoryRestartButton.style.cssText =
  'padding:15px 30px;'
  + 'font:bold 20px Arial;'
  + 'color:white;background:#228833;'
  + 'border:2px solid #55ff77;'
  + 'border-radius:8px;cursor:pointer;';

victoryRestartButton.addEventListener('click', () => {
  window.location.reload();
});

victoryScreen.appendChild(victoryRestartButton);

// Encerra a partida: mostra a tela final, bloqueia os controles do jogador
// e libera o mouse para que o botão de reiniciar possa ser clicado.
function endGame(screen) {
  screen.style.display = 'flex';
  player.gameStarted = false;
  player.fpsControls.unlock();
}

// A partida está em andamento entre o START e a morte ou a vitória.
function isGameRunning() {
  return gameStarted && !enemies.playerDead && !gameWon;
}

// Exibe ou esconde o indicador de invencibilidade.
// Som de cada impacto no jogador: um para o corpo e outro para o escudo.
enemies.onPlayerHit = blocked => {
  if (blocked) {
    sounds.play('escudo');
  } else {
    sounds.play('dano');
  }
};

// Sons dos fantasmas saem do próprio fantasma (ficam mais baixos de longe).
enemies.onEnemyHit = enemy => sounds.playAt('fantasmaAtingido', enemy.group);
enemies.onEnemyShoot = enemy => sounds.playAt('fantasmaTiro', enemy.group);
enemies.onEnemyDeath = enemy => sounds.playAt('fantasmaMorte', enemy.group);

// Som de cada disparo da besta.
weapon.onShoot = () => sounds.play('tiroBesta');

enemies.onInvincibilityChange = active => {
  invincibilityLabel.style.display = active ? 'block' : 'none';
};

// Atualiza a barra conforme o jogador recebe dano.
enemies.onPlayerDamage = health => {
  healthFill.style.width = `${health}%`;

  if (health <= 30) {
    healthFill.style.background = '#ff3333';
  } else if (health <= 60) {
    healthFill.style.background = '#ffcc00';
  } else {
    healthFill.style.background = '#22cc55';
  }
  // Exibe a tela de morte quando a vida chega a zero.
  if (health <= 0) {
    endGame(deathScreen);
  }
};

// Os inimigos só aparecem à noite.
lighting.onChange = isNight => {
  enemies.setNightMode(isNight);
  periodLabel.textContent = isNight ? 'Noite (18h) — H para dia' : 'Dia (10h) — H para noite';

  // O brilho da água e o sol ou a lua do céu seguem a luz principal.
  const sun = lighting.mainLight;
  const lightDirection = new THREE.Vector3().subVectors(sun.position, sun.target.position).normalize();
  water.material.uniforms.sunDirection.value.copy(lightDirection);
  water.material.uniforms.sunColor.value.copy(sun.color);
  sky.setNightMode(isNight, lightDirection);
  torches.setNightMode(isNight);
};

lighting.onChange(lighting.isNight);

document.addEventListener('keydown', event => {
  if (!gameStarted || event.repeat) return;

  // A música pode ser ligada e desligada a qualquer momento após o START.
  if (event.code === 'KeyQ') sounds.toggleMusic();

  // Os demais atalhos param de funcionar nas telas de morte e de vitória.
  if (!isGameRunning()) return;

  if (event.code === 'KeyH') lighting.toggle();
  if (event.code === 'KeyK') toggleAllKeys();
  if (event.code === 'KeyG') enemies.toggleInvincibility();
});

// Caixa de informações e controles.
const info = new InfoBox();
info.add("CASTELO DE BODIAM");
info.addParagraph();
info.add("CONTROLES E INFORMAÇÕES SOBRE O JOGO:");
info.add("- Clique em START e depois na tela para controlar o personagem");
info.add("- WASD/setas + mouse: movimentação e visão");
info.add("- Botão esquerdo do mouse: atirar");
info.add("- Botão direito do mouse: escudo");
info.add("- Shift: correr");
info.add("- Espaço: pular");
info.add("- Tecla C: câmera (orbital)");
info.add("- Tecla H: alternar entre dia/noite (inimigos aparecem à noite)");
info.add("- Tecla K: alternar entre todas as chaves/restaurar coleta anterior");
info.add("- Tecla G: ativar/desativar a invencibilidade");
info.add("- Tecla Q: ligar/desligar a música de fundo");
info.add("- Leve cada cristal ao pedestal da mesma cor para abrir o portal");
info.add("- Entre no portal para vencer o jogo");
info.show();

// Inicia a partida somente após o clique no botão START.
startButton.addEventListener('click', () => {
  if (startButton.disabled || loadingFailed || gameStarted) return;

  gameStarted = true;
  player.gameStarted = true;

  loadingScreen.style.display = 'none';

  // O clique no START libera o áudio do navegador e inicia a música.
  sounds.start();
});

/* ==========================================================
   4. JOGO: PORTAS, CHAVES, PEDESTAIS E PORTAL
   ========================================================== */
let heldSlots = [];   // índices dos cristais carregados pelo jogador
const CRYSTAL_NAMES = ['vermelho', 'verde', 'azul', 'amarelo'];
let keysBackup = null;
let portalOpen = 0;
let portalDirection = -1;   // 1 = abrindo, -1 = fechando (começa fechado)
let gameWon = false;

function placedKeys() {
  return pedestals.filter(pedestal => pedestal.key).length;
}

// Cada folha de porta abre quando o jogador, ou um fantasma andando,
// está a menos de 8 da dobradiça.
function updateDoors(delta) {
  const positions = [player.getPlayerPosition(), ...enemies.getMovingEnemyPositions()];
  const ease = 1 - Math.exp(-5 * Math.min(delta, 0.1));

  // O portão tem duas folhas: toca no máximo um som de porta por quadro.
  let doorSoundPlayed = false;

  for (const door of doors) {
    const { hinge, openAngle } = door;
    const near = positions.some(position => position.distanceTo(hinge.position) < 8);

    // Som quando a porta passa de fechando para abrindo.
    if (near && !door.opening && !doorSoundPlayed) {
      sounds.playAt('porta', hinge);
      doorSoundPlayed = true;
    }
    door.opening = near;

    let target = 0;
    if (near) target = openAngle;
    hinge.rotation.y = THREE.MathUtils.lerp(hinge.rotation.y, target, ease);
  }
}

// Recolhe os cristais deixados pelos inimigos quando o jogador se aproxima.
function collectKeys() {
  if (keysBackup) return;

  for (let i = enemies.keys.length - 1; i >= 0; i--) {
    if (player.getPlayerPosition().distanceTo(enemies.keys[i].position) < 3) {
      heldSlots.push(enemies.keys[i].userData.slot);
      enemies.removeKey(i);
      sounds.play('pegarCristal');
    }
  }
}

// Perto de um pedestal vazio, o cristal da mesma cor sai do inventário e vai para o tampo.
function placeKeys() {
  const position = player.getPlayerPosition();

  for (const pedestal of pedestals) {
    if (pedestal.key || !heldSlots.includes(pedestal.slot)) continue;
    if (Math.hypot(position.x - pedestal.x, position.z - pedestal.z) > 2.5) continue;

    const key = createKeyVisual(CRYSTAL_COLORS[pedestal.slot]);
    key.position.set(pedestal.x, pedestalHeight + 0.35, pedestal.z);
    key.material.emissiveIntensity = 0.8;
    key.children[0].intensity = 5;
    key.children[0].distance = 8;
    scene.add(key);
    pedestal.key = key;
    heldSlots.splice(heldSlots.indexOf(pedestal.slot), 1);
    sounds.play('cristalPedestal');
  }
}

// Atalho de teste (K): o jogador recebe as chaves que faltam nos pedestais.
// Pressionar K de novo desfaz tudo o que aconteceu durante o teste.
function toggleAllKeys() {
  if (!keysBackup) {
    keysBackup = { held: heldSlots, placed: pedestals.map(pedestal => pedestal.key) };
    heldSlots = pedestals.filter(pedestal => !pedestal.key).map(pedestal => pedestal.slot);
  } else {
    heldSlots = keysBackup.held;

    pedestals.forEach((pedestal, i) => {
      if (pedestal.key === keysBackup.placed[i]) return;

      scene.remove(pedestal.key);
      pedestal.key.geometry.dispose();
      pedestal.key.material.dispose();
      pedestal.key = null;
    });

    keysBackup = null;
  }

  enemies.setKeysVisible(!keysBackup);
}

// O portal abre em 2 segundos quando os 4 pedestais têm chave.
function updatePortal(delta) {
  const direction = placedKeys() === pedestals.length ? 1 : -1;

  // Som quando a tampa começa a abrir ou a fechar (se ainda não estiver no fim do curso).
  let lidCanMove = portalOpen > 0;
  if (direction === 1) lidCanMove = portalOpen < 1;
  if (direction !== portalDirection && lidCanMove) {
    sounds.play('portal');
  }
  portalDirection = direction;

  portalOpen = THREE.MathUtils.clamp(portalOpen + direction * delta / 2, 0, 1);

  for (const hinge of lidHinges) {
    hinge.rotation.z = -portalOpen * THREE.MathUtils.degToRad(100);
  }

  portalGlow.material.emissiveIntensity = 1.5 * portalOpen;
  portalGlow.rotation.z += delta * portalOpen;   // a espiral gira enquanto o portal está aberto
  portalLight.intensity = 30 * portalOpen;
}

// Verifica se o jogador entrou no portal completamente aberto.
function checkPortalEntry() {
    if (gameWon || enemies.playerDead || portalOpen < 1) return;

    const position = player.getPlayerPosition();

    const distance = Math.hypot(
        position.x,
        position.z - 14
    );

    if (distance <= 3.5) {
        gameWon = true;
        endGame(victoryScreen);
    }
}

function updateKeyCounter() {
  const held = heldSlots.map(slot => CRYSTAL_NAMES[slot]).join(', ');
  let text = `Cristais: ${heldSlots.length}/${pedestals.length}${held ? ` (${held})` : ''}`
    + `\nPedestais: ${placedKeys()}/${pedestals.length}`;

  if (portalOpen === 1) text += '\nPortal aberto!';

  if (keyCounter.textContent !== text) {
    keyCounter.textContent = text;
  }
}

/* ==========================================================
   5. LOOP DE RENDERIZAÇÃO
   ========================================================== */
const clock = new THREE.Clock();
let frameCount = 0;

function render() {
  requestAnimationFrame(render);

  const delta = clock.getDelta();

  // Executa a lógica do jogo somente depois do START.
  if (isGameRunning()) {
    updateDoors(delta);
    player.update(delta, [castle, terrain]);
    collectKeys();
    placeKeys();
    updatePortal(delta);
    checkPortalEntry();
    updateKeyCounter();

    weapon.update(
      delta,
      [castle, terrain, ...enemies.getCollidableObjects()],
      (object, intersection) => enemies.handleHit(intersection)
    );
  }

  // Os inimigos também aguardam o início da partida e param na vitória,
  // para o jogador não ser atingido depois de vencer.
  if (gameStarted && !gameWon) {
    enemies.update(delta);
  }

  water.material.uniforms.time.value += delta * 0.2;
  sky.update(delta, camera);
  torches.update();

  // A sombra do sol é refeita a cada 2 quadros: metade do custo, sem
  // diferença visível nas portas e nos fantasmas que se movem.
  frameCount++;
  if (frameCount % 2 === 0) renderer.shadowMap.needsUpdate = true;

  renderer.render(scene, camera);
}

render();
