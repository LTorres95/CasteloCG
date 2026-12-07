import * as THREE from 'three';
import { configureMeshes, CRYSTAL_COLORS } from './lighting.js';
import { arch, cut } from './csgUtils.js';
import { Water } from './assets/textures/Water.js';
import { GLTFLoader } from './build/jsm/loaders/GLTFLoader.js';

/* ==========================================================
   CRIAÇÃO DO CASTELO
   Recebe a cena e o sistema de iluminação.
   Retorna os elementos que o main.js precisa utilizar.
   ========================================================== */
export function createCastle(scene, lighting) {

/* ==========================================================
   1. MEDIDAS E CORES
   Eixos: x = leste/oeste, z = norte (-) / sul (+), y = altura.
   O centro do castelo fica em (0, 0), o piso do pátio em y = 0 e o
   portão no muro sul.

   Nenhuma peça usa coordenada "solta": toda posição é calculada a
   partir das medidas e das linhas de referência abaixo. Mudando uma
   medida aqui, as peças que dependem dela acompanham.
   ========================================================== */
const GROUND_Y = -1.2;
const HALF_W = 42, HALF_D = 34;
const WALL_H = 14, WALL_T = 2;
const WALL_FULL_H = WALL_H - GROUND_Y;
const WALK_W = 4;
const WALK_BASE = WALL_H - 0.5;
const TOWER_R = 5, TOWER_H = 20;
const TOWER_INNER_R = 3.9;
const TOWER_WALL_MID = (TOWER_R + TOWER_INNER_R) / 2;
const TOWER_FLOOR = WALL_H + 0.1;
const GATE_W = 10;
const GATE_TOWER_W = 8, GATE_TOWER_H = 22;
const SLIT_Y = 5.5;
const BUILDING_X = 16, BUILDING_Z = -6;
const PORTAL_Z = 14, PORTAL_R = 4;
const PEDESTAL_H = 1.7;

// --- Linhas de referência ---
const WEST = -HALF_W, EAST = HALF_W, NORTH = -HALF_D, SOUTH = HALF_D;   // eixo dos muros: piso, muros, seteiras, ameias e torres
const HALF_T = WALL_T / 2;                                              // meia espessura: bordas dos muros, torres laterais e dos fundos
const IN_WEST = WEST + HALF_T, IN_EAST = EAST - HALF_T, IN_NORTH = NORTH + HALF_T, IN_SOUTH = SOUTH - HALF_T;   // face interna dos muros: adarve e pilares
const GATE_TOWER_X = GATE_W / 2 + GATE_TOWER_W / 2;                     // centro das torres do portão; fim do muro sul
const GATE_EDGE = GATE_W / 2 + GATE_TOWER_W;                            // borda externa das torres do portão: seteiras, ameias e adarve
const GATE_FRONT = SOUTH + GATE_TOWER_W / 2, GATE_BACK = SOUTH - GATE_TOWER_W / 2;   // frente: piso do pórtico e acesso externo; fundo: adarve
const L_X = WEST + 10, L_Z = SOUTH - 16;                                // canto do "L": piso, muros, ameias, pilares e torre
const IN_L_X = L_X + HALF_T, IN_L_Z = L_Z - HALF_T;                     // face interna do "L": adarve
const WALK_WEST = IN_WEST + WALK_W, WALK_EAST = IN_EAST - WALK_W;       // borda interna do adarve: adarve, patamares e pilares
const WALK_NORTH = IN_NORTH + WALK_W, WALK_SOUTH = GATE_BACK - WALK_W;  // idem, mais escadas do pátio e posição dos inimigos

/* ==========================================================
   TEXTURAS E MATERIAIS
   Cada imagem é carregada uma vez e usada por vários materiais.
   A cor do material multiplica a textura (branco = cor original),
   o que permite escurecer a mesma pedra em outras peças.
   Filtragem: só linear, tanto na ampliação quanto na redução.
   ========================================================== */
const loader = new THREE.TextureLoader();
function loadTexture(file) {
  const texture = loader.load(file);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;           // repete a imagem
  texture.magFilter = texture.minFilter = THREE.LinearFilter;     // filtragem linear
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Normal map: cada pixel guarda a direção da normal (RGB = XYZ) e não uma cor,
// por isso não usa SRGBColorSpace. Repete junto com a textura, pois as UVs são as mesmas.
function loadNormal(file) {
  const texture = loader.load(file);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  return texture;
}

// Texturas CC0 de polyhaven.com e ambientcg.com
const stoneWall = loadTexture('./assets/textures/sandstone_blocks_05.jpg');  // blocos de arenito
const lightBlocks = loadTexture('./assets/textures/sandstone_blocks_08.jpg'); // arenito claro
const stonePath = loadTexture('./assets/textures/stone_pathway.jpg');        // caminho de pedras
const metal = loadTexture('./assets/textures/metal_plate_02.jpg');           // chapas de metal 
const darkStone = loadTexture('./assets/textures/marble016.jpg');            // pedra lisa escura (bases do pedestal)
const lightStone = loadTexture('./assets/textures/granite001b.jpg');         // pedra lisa clara (tronco dos pedestais)
const gate = loadTexture('./assets/textures/main_gate.png');
const paving = loadTexture('assets/textures/stone.jpg');
const grass = loadTexture('assets/textures/grass.jpg');
const sand = loadTexture('assets/textures/sand.jpg');

// Normal maps gerados a partir das próprias texturas: o brilho foi tratado como
// altura (juntas escuras ficam no fundo; em stone.jpg a junta é clara, então inverte).
const stoneWallNormal = loadNormal('./assets/textures/sandstone_blocks_05_normal.jpg');
const lightBlocksNormal = loadNormal('./assets/textures/sandstone_blocks_08_normal.jpg');
const stonePathNormal = loadNormal('./assets/textures/stone_pathway_normal.jpg');
const pavingNormal = loadNormal('./assets/textures/stone_normal.jpg');

const STONE = new THREE.MeshLambertMaterial({ map: stoneWall, normalMap: stoneWallNormal });                       // muros e torres
const DARK = new THREE.MeshLambertMaterial({ map: stoneWall, normalMap: stoneWallNormal, color: '#B5AFA5' });      // torres quadradas e pórtico
const MERLON = new THREE.MeshLambertMaterial({ map: stoneWall, normalMap: stoneWallNormal });                      // ameias
const SHADOW = new THREE.MeshLambertMaterial({ map: stoneWall, normalMap: stoneWallNormal, color: '#6E6A62' });    // dentro das seteiras
const HOUSE = new THREE.MeshLambertMaterial({ map: stoneWall, normalMap: stoneWallNormal });                       // paredes das casas
const WOOD = new THREE.MeshLambertMaterial({ map: gate });                             // portas
const PAVING = new THREE.MeshLambertMaterial({ map: paving, normalMap: pavingNormal });                            // adarve, escadas, portão
const COURTYARD = new THREE.MeshLambertMaterial({ map: stonePath, normalMap: stonePathNormal });                   // piso do pátio
const GRASS = new THREE.MeshLambertMaterial({ map: grass });                           // acesso e plano base
const SAND = new THREE.MeshLambertMaterial({ map: lightBlocks, normalMap: lightBlocksNormal });                    // caminho até a ilha
const MUD = new THREE.MeshLambertMaterial({ map: sand, color: '#6B5A40' });            // fundo do fosso (chão embaixo da água)
const TRAIL = new THREE.MeshLambertMaterial({ map: sand, color: '#D8C8A8' });          // trilha em volta do lago
const LID = new THREE.MeshLambertMaterial({ map: metal });                             // comporta do portal
const PEDESTAL_BASE = new THREE.MeshLambertMaterial({ map: darkStone });               // base e topo dos pedestais
const PEDESTAL_BODY = new THREE.MeshLambertMaterial({ map: lightStone });              // tronco dos pedestais

/* ==========================================================
   2. PEÇAS BÁSICAS
   As UVs de cada face são multiplicadas pelo tamanho da face / TILE,
   assim a textura se repete a cada TILE unidades em vez de esticar.
   ========================================================== */
const TILE = 4;
const castle = new THREE.Group();     // o castelo e o acesso: projetam sombra
const terrain = new THREE.Group();    // plano base e fundo do fosso: só recebem sombra
scene.add(castle, terrain);

// Pontos das tochas, preenchidos junto com cada parte do castelo e entregues
// ao main.js: { x, y, z } é a base da tocha na parede, angle vira a frente da
// tocha para fora da parede (0 = +z) e size é o tamanho (1 = tocha de parede).
const torchSpots = [];

// Multiplica as UVs dos vértices [from, to) por (u, v) / TILE.
function tileUV(geometry, u, v, from = 0, to = geometry.attributes.uv.count) {
  const uv = geometry.attributes.uv;
  for (let i = from; i < to; i++) uv.setXY(i, uv.getX(i) * u / TILE, uv.getY(i) * v / TILE);
  return geometry;
}

// Caixa: 6 faces de 4 vértices, na ordem +x, -x, +y, -y, +z, -z.
function boxGeometry(width, height, depth) {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  const faces = [[depth, height], [depth, height], [width, depth], [width, depth], [width, height], [width, height]];
  faces.forEach(([u, v], face) => tileUV(geometry, u, v, face * 4, face * 4 + 4));
  return geometry;
}

// Cilindro: a lateral usa a circunferência e a altura; as tampas, o diâmetro.
function cylinderGeometry(radius, height, segments) {
  const geometry = new THREE.CylinderGeometry(radius, radius, height, segments);
  const side = 2 * (segments + 1);              // vértices da lateral
  tileUV(geometry, 2 * Math.PI * radius, height, 0, side);
  return tileUV(geometry, 2 * radius, 2 * radius, side);
}

// Caixa de tamanho (width, height, depth). O centro fica em (x, z) e a BASE em y.
function box(width, height, depth, x, y, z, material, parent = castle) {
  const mesh = new THREE.Mesh(boxGeometry(width, height, depth), material);
  mesh.position.set(x, y + height / 2, z);
  mesh.userData.collider = { type: 'box', width, depth, bottom: -height / 2, top: height / 2 };
  parent.add(mesh);
  return mesh;
}

// A mesma caixa, descrita pelas bordas.
function boxBetween(x0, x1, z0, z1, y, height, material, parent = castle) {
  return box(x1 - x0, height, z1 - z0, (x0 + x1) / 2, y, (z0 + z1) / 2, material, parent);
}

// Lista de posições igualmente espaçadas.
function range(from, to, step) {
  const positions = [];
  for (let value = from; value <= to; value += step) positions.push(value);
  return positions;
}

// Cilindro em pé.
function cylinder(radius, height, x, y, z, material, segments = 24) {
  const mesh = new THREE.Mesh(cylinderGeometry(radius, height, segments), material);
  mesh.position.set(x, y + height / 2, z);
  mesh.userData.collider = { type: 'circle', radius, bottom: -height / 2, top: height / 2 };
  castle.add(mesh);
  return mesh;
}

// Molde de seteira para o CSG.
function slit(x, y, z, turned = false) {
  const cutter = arch(0.5, 2.2, 3, SHADOW);
  cutter.position.set(x, y, z);
  if (turned) cutter.rotation.y = Math.PI / 2;
  return cutter;
}

// Folha de porta presa a uma dobradiça.
const doors = [];
function door(hingeX, z, width, height, side, openAngle) {
  const hinge = new THREE.Group();
  hinge.position.set(hingeX, 0, z);
  hinge.add(box(width, height, 0.3, side * width / 2, 0, 0, WOOD));
  castle.add(hinge);
  doors.push({ hinge, openAngle });
}

/* ==========================================================
   3. PISO E MUROS
   ========================================================== */

// Piso do pátio em duas caixas, deixando de fora o canto do "L".
boxBetween(L_X - 0.5, EAST + 0.5, NORTH - 0.5, SOUTH + 0.5, GROUND_Y, -GROUND_Y, COURTYARD);
boxBetween(WEST - 0.5, L_X - 0.5, NORTH - 0.5, L_Z + 0.5, GROUND_Y, -GROUND_Y, COURTYARD);

// Muros.
const northWall = boxBetween(WEST, EAST, NORTH - HALF_T, NORTH + HALF_T, GROUND_Y, WALL_FULL_H, STONE);
const southWallW = boxBetween(L_X, -GATE_TOWER_X, SOUTH - HALF_T, SOUTH + HALF_T, GROUND_Y, WALL_FULL_H, STONE);
const southWallE = boxBetween(GATE_TOWER_X, EAST, SOUTH - HALF_T, SOUTH + HALF_T, GROUND_Y, WALL_FULL_H, STONE);
const westWall = boxBetween(WEST - HALF_T, WEST + HALF_T, NORTH, L_Z + HALF_T, GROUND_Y, WALL_FULL_H, STONE);
const elbowWall = boxBetween(WEST + HALF_T, L_X - HALF_T, L_Z - HALF_T, L_Z + HALF_T, GROUND_Y, WALL_FULL_H, STONE);
const recessWall = boxBetween(L_X - HALF_T, L_X + HALF_T, L_Z - HALF_T, SOUTH, GROUND_Y, WALL_FULL_H, STONE);
const eastWall = boxBetween(EAST - HALF_T, EAST + HALF_T, NORTH, SOUTH, GROUND_Y, WALL_FULL_H, STONE);

// Seteiras.
cut(northWall, range(WEST + 12, EAST - 12, 10).map(x => slit(x, SLIT_Y, NORTH)));
cut(southWallW, range(L_X + 12, -GATE_EDGE - 5, 10).map(x => slit(x, SLIT_Y, SOUTH)));
cut(southWallE, range(GATE_EDGE + 7, EAST - 12, 10).map(x => slit(x, SLIT_Y, SOUTH)));
cut(westWall, range(NORTH + 14, L_Z - 5, 10).map(z => slit(WEST, SLIT_Y, z, true)));
cut(eastWall, range(NORTH + 14, SOUTH - 14, 10).map(z => slit(EAST, SLIT_Y, z, true)));
cut(elbowWall, [slit((WEST + L_X) / 2, SLIT_Y, L_Z)]);
cut(recessWall, [slit(L_X, SLIT_Y, (L_Z + SOUTH - TOWER_R) / 2, true)]);

// Ameias na borda de fora dos muros.
for (const x of range(WEST + 8, EAST - 8, 4)) box(2, 1.6, 1, x, WALL_H, NORTH - 0.5, MERLON);
for (const x of range(L_X + 6, -GATE_EDGE - 1, 4)) box(2, 1.6, 1, x, WALL_H, SOUTH + 0.5, MERLON);
for (const x of range(GATE_EDGE + 1, EAST - 8, 4)) box(2, 1.6, 1, x, WALL_H, SOUTH + 0.5, MERLON);
for (const z of range(NORTH + 8, L_Z - 4, 4)) box(1, 1.6, 2, WEST - 0.5, WALL_H, z, MERLON);
for (const z of range(NORTH + 8, SOUTH - 8, 4)) box(1, 1.6, 2, EAST + 0.5, WALL_H, z, MERLON);
for (const x of range(WEST + 2, L_X - 4, 4)) box(2, 1.6, 1, x, WALL_H, L_Z + 0.5, MERLON);
for (const z of range(L_Z + 4, SOUTH - 8, 4)) box(1, 1.6, 2, L_X - 0.5, WALL_H, z, MERLON);

/* ==========================================================
   4. ADARVE E ESCADAS DO PÁTIO
   ========================================================== */
boxBetween(IN_WEST, IN_EAST, IN_NORTH, WALK_NORTH, WALK_BASE, 0.5, PAVING);
boxBetween(IN_WEST, WALK_WEST, WALK_NORTH, IN_L_Z, WALK_BASE, 0.5, PAVING);
boxBetween(WALK_WEST, IN_L_X + WALK_W, IN_L_Z - WALK_W, IN_L_Z, WALK_BASE, 0.5, PAVING);
boxBetween(IN_L_X, IN_L_X + WALK_W, IN_L_Z, WALK_SOUTH, WALK_BASE, 0.5, PAVING);
boxBetween(WALK_EAST, IN_EAST, WALK_NORTH, WALK_SOUTH, WALK_BASE, 0.5, PAVING);
boxBetween(IN_L_X, IN_EAST, WALK_SOUTH, GATE_BACK, WALK_BASE, 0.5, PAVING);
boxBetween(IN_L_X, -GATE_EDGE, GATE_BACK, IN_SOUTH, WALK_BASE, 0.5, PAVING);
boxBetween(GATE_EDGE, IN_EAST, GATE_BACK, IN_SOUTH, WALK_BASE, 0.5, PAVING);

// Patamares em frente às portas das torres do norte.
boxBetween(WALK_WEST, WALK_WEST + WALK_W, WALK_NORTH, WALK_NORTH + WALK_W, WALK_BASE, 0.5, PAVING);
boxBetween(WALK_EAST - WALK_W, WALK_EAST, WALK_NORTH, WALK_NORTH + WALK_W, WALK_BASE, 0.5, PAVING);

// Pilares que sustentam o adarve.
for (const x of range(WEST + 7, EAST - 7, 10)) boxBetween(x - 0.8, x + 0.8, IN_NORTH, WALK_NORTH, 0, WALK_BASE, STONE);
for (const x of range(L_X + 7, -GATE_EDGE - 1, 10)) boxBetween(x - 0.8, x + 0.8, WALK_SOUTH, GATE_BACK, 0, WALK_BASE, STONE);
for (const x of range(GATE_EDGE + 2, EAST - 7, 10)) boxBetween(x - 0.8, x + 0.8, WALK_SOUTH, GATE_BACK, 0, WALK_BASE, STONE);
for (const z of range(NORTH + 9, L_Z - 3, 10)) boxBetween(IN_WEST, WALK_WEST, z - 0.8, z + 0.8, 0, WALK_BASE, STONE);
for (const z of range(NORTH + 9, WALK_SOUTH - 5, 10)) boxBetween(WALK_EAST, IN_EAST, z - 0.8, z + 0.8, 0, WALK_BASE, STONE);

// Duas escadas do pátio até o adarve.
const STEPS = 16, STEP_RUN = 1.2, STAIR_X = HALF_W - 12;
for (let i = 0; i < STEPS; i++) {
  const height = (i + 1) * WALL_H / STEPS;
  const fromTop = (STEPS - 1 - i) * STEP_RUN + STEP_RUN / 2;
  box(3, height, STEP_RUN, -STAIR_X, 0, WALK_NORTH + fromTop, PAVING);
  box(3, height, STEP_RUN, STAIR_X, 0, WALK_SOUTH - fromTop, PAVING);
}

/* ==========================================================
   5. TORRES DE CANTO
   ========================================================== */
const towerModel = new THREE.Mesh(cylinderGeometry(TOWER_R, TOWER_H, 32), STONE);
towerModel.position.y = TOWER_H / 2;

const towerHollow = new THREE.Mesh(cylinderGeometry(TOWER_INNER_R, 8, 32), STONE);
towerHollow.position.y = TOWER_FLOOR + 4;

const towerDoor = arch(1.5, 2.3, 3, STONE);
towerDoor.position.set(TOWER_WALL_MID, TOWER_FLOOR, 0);
towerDoor.rotation.y = Math.PI / 2;

// Sala aberta no alto da torre: 4 seteiras voltadas para fora. A porta fica
// em +x (ângulo 0) e os muros saem a ±45°, então as seteiras ocupam o lado
// oposto, de 90° a 270°.
const upperSlits = [1, 2, 3, 4].map(i => {
  const a = Math.PI / 2 + (i - 1) * Math.PI / 3;
  const cutter = slit(Math.cos(a) * TOWER_WALL_MID, TOWER_FLOOR + 1, Math.sin(a) * TOWER_WALL_MID);
  cutter.rotation.y = Math.PI / 2 - a;     // profundidade do molde na direção radial
  return cutter;
});

cut(towerModel, [
  towerHollow,
  towerDoor,
  slit(-TOWER_R, 5, 0, true),
  slit(-TOWER_R, 10, 0, true),
  ...upperSlits
]);

function tower(x, z, doorAngle) {
  cylinder(TOWER_R, -GROUND_Y, x, GROUND_Y, z, STONE, 32);

  const mesh = new THREE.Mesh(towerModel.geometry, towerModel.material);
  mesh.position.set(x, TOWER_H / 2, z);
  mesh.rotation.y = -doorAngle;

  const floor = TOWER_FLOOR - TOWER_H / 2;
  mesh.userData.colliderParts = [
    { shape: { type: 'circle', radius: TOWER_R, bottom: -TOWER_H / 2, top: floor },
      matrix: new THREE.Matrix4() },
    { shape: { type: 'circle', radius: TOWER_R, innerRadius: TOWER_INNER_R, bottom: floor, top: TOWER_H / 2,
        opening: { width: 1.5, bottom: floor, top: floor + 2.3 } },
      matrix: new THREE.Matrix4() }
  ];
  castle.add(mesh);

  // Tocha na sala do alto, na parede oposta à porta, virada para o centro.
  torchSpots.push({
    x: x - Math.cos(doorAngle) * TOWER_INNER_R, y: TOWER_FLOOR + 1.2, z: z - Math.sin(doorAngle) * TOWER_INNER_R,
    angle: Math.atan2(Math.cos(doorAngle), Math.sin(doorAngle)), size: 1
  });

  // 12 ameias em volta do topo.
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    const merlon = box(1.2, 1.6, 1.6,
      x + Math.cos(a) * TOWER_WALL_MID, TOWER_H, z + Math.sin(a) * TOWER_WALL_MID, MERLON);
    merlon.rotation.y = -a;
  }

}

tower(WEST, NORTH, Math.PI / 4);
tower(EAST, NORTH, 3 * Math.PI / 4);
tower(EAST, SOUTH, -3 * Math.PI / 4);
tower(L_X, SOUTH, -Math.PI / 4);

/* ==========================================================
   6. TORRES QUADRADAS E PORTÃO
   ========================================================== */

// Torres no meio dos muros leste e oeste.
for (const side of [-1, 1]) {
  const inner = side * (HALF_W + HALF_T);
  const outer = inner + side * 6;
  const sideTower = box(6, 17 - GROUND_Y, 8, (inner + outer) / 2, GROUND_Y, 0, DARK);
  cut(sideTower, [slit(outer, 6, 0, true), slit(outer, 11, 0, true)]);
  for (const z of [-3, 0, 3]) box(1, 1.6, 2, outer - side * 0.5, 17, z, MERLON);
  // Tocha na face voltada para o pátio, acima do muro, entre duas ameias.
  torchSpots.push({ x: inner, y: WALL_H + 1.8, z: 0, angle: -side * Math.PI / 2, size: 1 });
}

// Torre dos fundos.
const BACK_INNER = NORTH - HALF_T, BACK_OUTER = BACK_INNER - 6;
const backTower = box(8, 16 - GROUND_Y, 6, 0, GROUND_Y, (BACK_INNER + BACK_OUTER) / 2, DARK);
cut(backTower, [slit(-2, 6, BACK_OUTER), slit(2, 6, BACK_OUTER), slit(0, 11, BACK_OUTER)]);
for (const x of [-3, 0, 3]) box(2, 1.6, 1, x, 16, BACK_OUTER + 0.5, MERLON);
torchSpots.push({ x: 0, y: WALL_H + 0.6, z: BACK_INNER, angle: 0, size: 1 });

// Duas torres do portão.
for (const side of [-1, 1]) {
  const x = side * GATE_TOWER_X;
  const gateTower = box(GATE_TOWER_W, GATE_TOWER_H - GROUND_Y, GATE_TOWER_W, x, GROUND_Y, SOUTH, STONE);
  cut(gateTower, [slit(x, 6, GATE_FRONT), slit(x, 14, GATE_FRONT)]);
  for (const dx of [-3, 0, 3]) {
    box(2, 1.6, 1, x + dx, GATE_TOWER_H, GATE_FRONT - 0.5, MERLON);
    box(2, 1.6, 1, x + dx, GATE_TOWER_H, GATE_BACK + 0.5, MERLON);
  }
  // Uma tocha atrás, sobre o adarve, e outra na frente, ladeando a entrada do pórtico.
  torchSpots.push({ x, y: WALL_H + 2, z: GATE_BACK, angle: Math.PI, size: 1 });
  torchSpots.push({ x: side * (GATE_W / 2 + 1), y: 3.5, z: GATE_FRONT, angle: 0, size: 1.2 });
}

// Pórtico.
const PORTICO_H = 20, PORTICO_D = 6;
const portico = box(GATE_W + 2, PORTICO_H, PORTICO_D, 0, 0, SOUTH, DARK);
const porticoArch = arch(GATE_W - 0.4, 8, PORTICO_D + 2, DARK);
porticoArch.position.set(0, -1, SOUTH);
cut(portico, [porticoArch]);
portico.userData.collider.bottom = 7 - PORTICO_H / 2;
for (const x of [-3, 0, 3]) box(2, 1.6, 1, x, PORTICO_H, SOUTH + PORTICO_D / 2 - 0.5, MERLON);

// Piso sob o pórtico.
boxBetween(-GATE_W / 2, GATE_W / 2, SOUTH + 0.5, GATE_FRONT, GROUND_Y, -GROUND_Y, PAVING);

// Portão principal.
const LEAF_W = GATE_W / 2 - 0.2;
door(-LEAF_W, SOUTH, LEAF_W, 12, +1, Math.PI / 2);
door(LEAF_W, SOUTH, LEAF_W, 12, -1, -Math.PI / 2);

/* ==========================================================
   7. ACESSO EXTERNO
   ========================================================== */
const GRASS_H = 1.1, SAND_H = 1.15;
const GRASS_Y = GROUND_Y + GRASS_H;
const PATH_END = GATE_FRONT + 28;
const ISLAND_R = 10;
const ISLAND_Z = PATH_END + ISLAND_R;


// O mundo é uma matriz 3x3 de células de lado CELL, vista de cima:
//     +--------+--------+--------+
//     |  terra |  terra |  terra |
//     +--------+--------+--------+
//     |  terra |  fosso |  terra |     fosso = água + castelo + acesso
//     +--------+--------+--------+
//     |  terra |  terra |  terra |
//     +--------+--------+--------+
const CELL = 200;                                            // lado de cada célula da matriz 3x3
const MOAT_Z = 20;                                           // centro do fosso (puxado para o sul por causa do acesso)
const MOAT_W = -CELL / 2, MOAT_E = CELL / 2;                 // bordas do fosso em x
const MOAT_N = MOAT_Z - CELL / 2, MOAT_S = MOAT_Z + CELL / 2;   // bordas do fosso em z
const WORLD_W = MOAT_W - CELL, WORLD_E = MOAT_E + CELL;      // bordas do mundo em x
const WORLD_N = MOAT_N - CELL, WORLD_S = MOAT_S + CELL;      // bordas do mundo em z
const WATER_Y = GROUND_Y + 0.6;                              // superfície da água: abaixo da grama, acima do fundo

// Aterro de grama em linha reta do portão até a margem sul do lago (MOAT_S),
// passando pela ilha. O caminho de blocos corre por cima e entra um pouco na margem.
boxBetween(-2.5, 2.5, GATE_FRONT, ISLAND_Z - ISLAND_R, GROUND_Y, GRASS_H, GRASS);
boxBetween(-2.5, 2.5, ISLAND_Z + ISLAND_R, MOAT_S, GROUND_Y, GRASS_H, GRASS);

const island = cylinder(ISLAND_R / Math.cos(Math.PI / 8), GRASS_H, 0, GROUND_Y, ISLAND_Z, GRASS, 8);
island.rotation.y = Math.PI / 8;
island.userData.collider.radius = ISLAND_R;
const RING_IN = 8, RING_W = 3;                               // trilha em volta do lago: distância da margem e largura
const RING_OUT = RING_IN + RING_W;
boxBetween(-1.2, 1.2, GATE_FRONT, MOAT_S + RING_IN, GROUND_Y, SAND_H, SAND);

// Ruína de uma guarita.
const RUIN_X = 2.5, RUIN_Z = GATE_FRONT + 11;
boxBetween(RUIN_X, RUIN_X + 6, RUIN_Z, RUIN_Z + 9, GROUND_Y, GRASS_H, DARK);
box(4.5, 3, 0.6, RUIN_X + 3, GRASS_Y, RUIN_Z + 0.5, STONE);
box(0.6, 2, 6, RUIN_X + 5.7, GRASS_Y, RUIN_Z + 4.5, STONE);
box(0.6, 1.2, 2, RUIN_X + 0.4, GRASS_Y, RUIN_Z + 7.5, STONE);

// Trilha de terra em volta do lago: norte e sul de ponta a ponta, leste e oeste entre elas.
boxBetween(MOAT_W - RING_OUT, MOAT_E + RING_OUT, MOAT_N - RING_OUT, MOAT_N - RING_IN, GROUND_Y, SAND_H, TRAIL, terrain);
boxBetween(MOAT_W - RING_OUT, MOAT_E + RING_OUT, MOAT_S + RING_IN, MOAT_S + RING_OUT, GROUND_Y, SAND_H, TRAIL, terrain);
boxBetween(MOAT_W - RING_OUT, MOAT_W - RING_IN, MOAT_N - RING_IN, MOAT_S + RING_IN, GROUND_Y, SAND_H, TRAIL, terrain);
boxBetween(MOAT_E + RING_IN, MOAT_E + RING_OUT, MOAT_N - RING_IN, MOAT_S + RING_IN, GROUND_Y, SAND_H, TRAIL, terrain);

// Árvores ao longo da margem: algumas entre a água e a trilha, a maioria do lado de fora.
// rand() é um pseudoaleatório fixo, para o cenário sair igual a cada execução.
const rand = i => { const s = Math.sin(i * 127.1) * 43758.5453; return s - Math.floor(s); };
const treeSpots = [];
for (let i = 0; i < 80; i++) {
  const d = rand(i + 0.3) < 0.3 ? 2 + rand(i + 0.6) * 4 : RING_OUT + 3 + rand(i + 0.6) * 30;   // distância da margem
  const t = rand(i);
  const [x, z] = [
    [MOAT_W - d + t * (CELL + 2 * d), MOAT_N - d],     // norte
    [MOAT_W - d + t * (CELL + 2 * d), MOAT_S + d],     // sul
    [MOAT_W - d, MOAT_N - d + t * (CELL + 2 * d)],     // oeste
    [MOAT_E + d, MOAT_N - d + t * (CELL + 2 * d)]      // leste
  ][i % 4];
  if (z > MOAT_S && Math.abs(x) < 12) continue;        // deixa livre a chegada do caminho do portão
  treeSpots.push({ x, z, model: i % 2, height: 10 + rand(i + 0.9) * 6, angle: rand(i + 0.1) * 2 * Math.PI });
}

const treeLoader = new GLTFLoader();
['tree1.glb', 'tree2.glb'].forEach((file, model) => {
  treeLoader.load('./assets/environment/trees/' + file, gltf => {
    const source = gltf.scene;
    // Converte para Lambert como os demais modelos importados (mantém texturas e normal map).
    configureMeshes(source, true);
    const size = new THREE.Box3().setFromObject(source);
    const sourceHeight = size.max.y - size.min.y;

    for (const spot of treeSpots.filter(spot => spot.model === model)) {
      const scale = spot.height / sourceHeight;
      const tree = source.clone();
      tree.scale.setScalar(scale);
      tree.position.y = -size.min.y * scale;
      tree.rotation.y = spot.angle;

      const holder = new THREE.Group();                 // colisão do tronco fora da escala do modelo
      holder.position.set(spot.x, GRASS_Y, spot.z);
      holder.userData.collider = { type: 'circle', radius: 0.6, bottom: 0, top: spot.height };
      holder.add(tree);
      terrain.add(holder);
    }
  });
});

/* ==========================================================
   8. PÁTIO: CASAS, PORTAL E PEDESTAIS
   ========================================================== */

// Construção das casas.
function building(x, z) {
  const W = 14, H = 6, D = 10, T = 0.6;
  const DOOR_W = 3, DOOR_H = 5;
  const front = z + D / 2 - T / 2;

  box(T, H, D, x - W / 2 + T / 2, 0, z, HOUSE);
  box(T, H, D, x + W / 2 - T / 2, 0, z, HOUSE);
  box(W - 2 * T, H, T, x, 0, z - D / 2 + T / 2, HOUSE);
  boxBetween(x - W / 2 + T, x - DOOR_W / 2, front - T / 2, front + T / 2, 0, H, HOUSE);
  boxBetween(x + DOOR_W / 2, x + W / 2 - T, front - T / 2, front + T / 2, 0, H, HOUSE);
  box(DOOR_W, H - DOOR_H, T, x, DOOR_H, front, HOUSE);
  box(W - 2 * T, 0.4, D - 2 * T, x, H - 0.4, z, HOUSE);
  door(x - DOOR_W / 2, front, DOOR_W, DOOR_H, +1, -Math.PI / 2);

  // Tocha dentro da casa, na parede do fundo.
  torchSpots.push({ x, y: 2.8, z: z - D / 2 + T, angle: 0, size: 1 });

  // 8 degraus maciços e patamar.
  const stairX = x - W / 2 - 1.5;
  for (let i = 0; i < 8; i++) {
    box(3, (i + 1) * H / 8, 1, stairX, 0, z - D / 2 + 0.5 + i, PAVING);
  }
  box(3, H, 2, stairX, 0, z + D / 2 - 1, PAVING);
}

building(-BUILDING_X, BUILDING_Z);
building(BUILDING_X, BUILDING_Z);

// Portal: escotilha redonda fechada por duas meias tampas.
const halfCircle = new THREE.Shape();
halfCircle.absarc(-PORTAL_R, 0, PORTAL_R, -Math.PI / 2, Math.PI / 2);
const lidGeometry = new THREE.ExtrudeGeometry(halfCircle, { depth: 0.2, bevelEnabled: false, curveSegments: 24 });
tileUV(lidGeometry, 1, 1);    // a extrusão já gera UVs em unidades do mundo: só divide por TILE
lidGeometry.rotateX(Math.PI / 2);
const lidOutline = halfCircle.getPoints(24).map(point => [point.x, point.y]);

const lidHinges = [];
for (const side of [1, -1]) {
  const lid = new THREE.Mesh(lidGeometry, LID);
  lid.userData.collider = { type: 'polygon', points: lidOutline, bottom: -0.2, top: 0, panel: true };
  const hinge = new THREE.Group();
  hinge.position.set(side * PORTAL_R, 0.2, PORTAL_Z);
  if (side === -1) hinge.rotation.y = Math.PI;
  hinge.add(lid);
  castle.add(hinge);
  lidHinges.push(hinge);
}

// Textura do portal desenhada em canvas: fundo roxo radial e 4 braços em espiral.
let portalCanvasTexture = null;
function portalTexture() {
  if (portalCanvasTexture) return portalCanvasTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');

  const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  gradient.addColorStop(0, '#f0e0ff');
  gradient.addColorStop(0.4, '#8a4dff');
  gradient.addColorStop(1, '#1c0640');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(230, 200, 255, 0.45)';
  ctx.lineWidth = 6;
  for (let arm = 0; arm < 4; arm++) {
    ctx.beginPath();
    for (let r = 0; r <= 128; r += 2) {
      const a = arm * Math.PI / 2 + r * 0.05;
      ctx.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
    }
    ctx.stroke();
  }

  portalCanvasTexture = new THREE.CanvasTexture(canvas);
  portalCanvasTexture.magFilter = portalCanvasTexture.minFilter = THREE.LinearFilter;
  portalCanvasTexture.colorSpace = THREE.SRGBColorSpace;
  return portalCanvasTexture;
}

// Aro de pedra, brilho e luz do portal.
const portalRim = new THREE.Mesh(new THREE.RingGeometry(PORTAL_R, PORTAL_R + 0.9, 48), DARK);
portalRim.rotation.x = -Math.PI / 2;
portalRim.position.set(0, 0.02, PORTAL_Z);
const portalGlow = new THREE.Mesh(new THREE.CircleGeometry(PORTAL_R, 48),
  new THREE.MeshLambertMaterial({ map: portalTexture(), emissive: 0xffffff, emissiveMap: portalTexture(), emissiveIntensity: 0 }));
portalGlow.rotation.x = -Math.PI / 2;
portalGlow.position.set(0, 0.01, PORTAL_Z);
const portalLight = new THREE.PointLight(0x8f6bff, 0, 20);
portalLight.position.set(0, 1.5, PORTAL_Z);
castle.add(portalRim, portalGlow, portalLight);

// Faz as faces dos vértices [from, to) mostrarem a imagem inteira, sem repetir.
// Cada face tem 4 vértices, nos cantos (0,1), (1,1), (0,0) e (1,0).
function fullUV(geometry, from, to) {
  const corners = [[0, 1], [1, 1], [0, 0], [1, 0]];
  const uv = geometry.attributes.uv;
  for (let i = from; i < to; i++) uv.setXY(i, corners[i % 4][0], corners[i % 4][1]);
}

// Face de pedestal: moldura de pedra e um cristal na cor do pedestal.
function pedestalTexture(color) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const hex = '#' + new THREE.Color(color).getHexString();

  ctx.fillStyle = '#6b6258';
  ctx.fillRect(0, 0, 128, 128);
  const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 56);
  gradient.addColorStop(0, hex);
  gradient.addColorStop(1, '#1a1612');
  ctx.fillStyle = gradient;
  ctx.fillRect(12, 12, 104, 104);

  // Losango do cristal com contorno claro.
  ctx.beginPath();
  ctx.moveTo(64, 22); ctx.lineTo(92, 64); ctx.lineTo(64, 106); ctx.lineTo(36, 64);
  ctx.closePath();
  ctx.fillStyle = hex;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// 4 pedestais em volta do portal. O pedestal i recebe o cristal i e
// mostra a cor dele em duas faixas no tronco e em duas placas texturizadas,
// uma na frente e outra no verso (lados +z e -z).
const pedestals = [];
const PEDESTAL_GAP = PORTAL_R + 1;
const PEDESTAL_R = 0.55, PLAQUE = 0.55;
[[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([sideX, sideZ], slot) => {
  const x = sideX * PEDESTAL_GAP, z = PORTAL_Z + sideZ * PEDESTAL_GAP;
  const color = CRYSTAL_COLORS[slot];
  const band = new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.5 });
  const texture = pedestalTexture(color);
  const face = new THREE.MeshLambertMaterial({ map: texture, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 0.3 });
  cylinder(0.95, 0.4, x, 0, z, PEDESTAL_BASE);
  cylinder(PEDESTAL_R, 1.1, x, 0.4, z, PEDESTAL_BODY);
  cylinder(0.58, 0.12, x, 0.55, z, band);
  cylinder(0.58, 0.12, x, 1.3, z, band);
  // Placas entre as faixas, meio embutidas no tronco para não deixar fresta.
  for (const side of [1, -1]) {
    const plaque = box(PLAQUE, PLAQUE, 0.12, x, 0.71, z + side * (PEDESTAL_R - 0.05),
      [PEDESTAL_BASE, PEDESTAL_BASE, PEDESTAL_BASE, PEDESTAL_BASE, face, face]);
    fullUV(plaque.geometry, 16, 24);   // faces +z e -z
  }
  cylinder(0.8, 0.2, x, 1.5, z, PEDESTAL_BASE);
  // Tocha pequena na lateral do tronco, do lado oposto ao portal.
  torchSpots.push({ x: x + sideX * PEDESTAL_R, y: 0.5, z, angle: sideX * Math.PI / 2, size: 0.5 });
  pedestals.push({ x, z, slot, key: null });
});

/* ==========================================================
   9. FINALIZAÇÃO DO CENÁRIO
   ========================================================== */

// Plano base: as 8 células de terra em volta do fosso, na altura da grama.
boxBetween(WORLD_W, WORLD_E, WORLD_N, MOAT_N, GROUND_Y, GRASS_H, GRASS, terrain);       // fileira norte
boxBetween(WORLD_W, WORLD_E, MOAT_S, WORLD_S, GROUND_Y, GRASS_H, GRASS, terrain);       // fileira sul
boxBetween(WORLD_W, MOAT_W, MOAT_N, MOAT_S, GROUND_Y, GRASS_H, GRASS, terrain);         // célula oeste
boxBetween(MOAT_E, WORLD_E, MOAT_N, MOAT_S, GROUND_Y, GRASS_H, GRASS, terrain);         // célula leste

// Fundo do fosso: plano sob todo o mundo. Serve de apoio, mas não é um obstáculo (solid: false).
const ground = new THREE.Mesh(tileUV(new THREE.PlaneGeometry(3 * CELL, 3 * CELL), 3 * CELL, 3 * CELL).rotateX(-Math.PI / 2), MUD);
ground.position.set(0, GROUND_Y, MOAT_Z);
ground.userData.collider = { type: 'box', width: 3 * CELL, depth: 3 * CELL, bottom: 0, top: 0, solid: false };
terrain.add(ground);

// Água (shader Water do three.js, do build/jsm/objects): um plano que reflete
// a cena e ondula com o mapa de normais "waternormals" do repositório.
// O main.js avança o tempo (uniform "time") e faz o sol acompanhar o dia/noite.
// Obs.: Não tem colisão. o jogador anda no fundo do fosso, com a água "pela canela".
const water = new Water(new THREE.PlaneGeometry(CELL, CELL), {
  textureWidth: 256, textureHeight: 256,                     // resolução da reflexão (as ondas disfarçam)
  waterNormals: new THREE.TextureLoader().load('assets/textures/NormalMapping/waternormals.jpg',
    texture => { texture.wrapS = texture.wrapT = THREE.RepeatWrapping; }),
  sunDirection: new THREE.Vector3(0, 1, 0),
  sunColor: 0xffffff,
  waterColor: 0x1E3B2C,                                     // verde escuro, como o fosso de Bodiam 0x1E3B2C
  distortionScale: 0.5                                       // quanto as ondas deformam o reflexo
});
water.material.uniforms.size.value = 0.3;                    // < 1: ondas maiores e mais suaves
water.rotation.x = -Math.PI / 2;
water.position.set(0, WATER_Y, MOAT_Z);
scene.add(water);

configureMeshes(castle);
terrain.traverse(object => { object.receiveShadow = true; });   // o chão só recebe sombra
lighting.setEnvironment(castle, GROUND_Y);

// Posições dos inimigos calculadas a partir das medidas do castelo.
const enemyPositions = {
  enemyOnWall: new THREE.Vector3(0, WALL_H + 0.55, (IN_NORTH + WALK_NORTH) / 2),
  enemyInHouseW: new THREE.Vector3(-BUILDING_X, 0, BUILDING_Z),
  enemyInYard: new THREE.Vector3(0, 0, (PORTAL_Z + PORTAL_R + WALK_SOUTH) / 2),
  enemyInHouseE: new THREE.Vector3(BUILDING_X, 0, BUILDING_Z)
};

// Entrega ao main.js os elementos que ele precisa utilizar.
return {
  castle,
  terrain,
  water,
  doors,
  lidHinges,
  portalGlow,
  portalLight,
  pedestals,
  pedestalHeight: PEDESTAL_H,
  torchSpots,
  enemyPositions
};

}
