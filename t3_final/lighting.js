import * as THREE from 'three';

// Configurações de cor, intensidade e direção da iluminação diurna e noturna.
const DAY = {
    background: 0xaacbe3, color: 0xfff2dd, intensity: 2.5,
    ambientColor: 0xffffff, ambientIntensity: 0.65,
    offset: new THREE.Vector3(65, 100, 45)
};
const NIGHT = {
    background: 0x10192e, color: 0xb8ceff, intensity: 0.7,
    ambientColor: 0xb5c7e8, ambientIntensity: 0.4,
    offset: new THREE.Vector3(-65, 100, -45)
};

// Reflexão difusa de Lambert: superfícies foscas de pedra e madeira.
export function createStoneMaterial(color = 0x969187) {
    return new THREE.MeshLambertMaterial({ color });
}

export function createWoodMaterial(color = 0x65452f) {
    return new THREE.MeshLambertMaterial({ color });
}

// Materiais estáticos do ambiente são compartilhados por cor. Não devem ser
// alterados ou descartados por uma peça individual do castelo.
const environmentMaterials = new Map();
export function getEnvironmentMaterial(color) {
    const value = new THREE.Color(color);
    const key = `${value.r}:${value.g}:${value.b}`;
    if (!environmentMaterials.has(key)) {
        environmentMaterials.set(key, createStoneMaterial(value));
    }
    return environmentMaterials.get(key);
}

// Phong calcula a iluminação por fragmento e permite reflexo especular.
// specular controla a cor do brilho; shininess controla sua concentração.
export function createMetalMaterial(color = 0x92999f) {
    return new THREE.MeshPhongMaterial({
        color,
        specular: 0x999999,
        shininess: 80
    });
}

function createImportedMaterial(source) {
    // Converte os materiais da besta, dos dardos e dos inimigos para Lambert.
    // Materiais importados permanecem independentes para permitir o fade.
    if (/wood/.test(source.name.toLowerCase())) return createWoodMaterial(source.color);
    return createStoneMaterial(source.color);
}

// Converte materiais importados preservando suas propriedades visuais compatíveis.
// O cache é local a cada modelo: a opacidade de um inimigo não afeta outro.
export function configureMeshes(root, convertMaterials = false) {
    const converted = new Map();
    function convertMaterial(source) {
        if (converted.has(source)) return converted.get(source);
        const material = createImportedMaterial(source);
        const properties = [
            'name', 'color', 'map', 'alphaMap', 'opacity', 'transparent',
            'alphaTest', 'side', 'depthWrite', 'depthTest', 'vertexColors',
            'emissive', 'emissiveMap', 'emissiveIntensity', 'normalMap',
            'normalScale', 'normalMapType', 'bumpMap', 'bumpScale',
            'aoMap', 'aoMapIntensity', 'lightMap', 'lightMapIntensity',
            'flatShading', 'fog', 'toneMapped', 'premultipliedAlpha'
        ];
        for (const property of properties) {
            if (source[property] === undefined || !(property in material)) continue;
            if (material[property] && typeof material[property].copy === 'function') {
                material[property].copy(source[property]);
            } else {
                material[property] = source[property];
            }
        }
        converted.set(source, material);
        return material;
    }
    root.traverse(object => {
        if (!object.isMesh) return;
        object.castShadow = true;
        object.receiveShadow = true;
        if (!convertMaterials || !object.material) return;
        if (Array.isArray(object.material)) {
            object.material = object.material.map(convertMaterial);
        } else {
            object.material = convertMaterial(object.material);
        }
    });
}

export class LightingSystem {
    constructor(scene, renderer) {
        this.scene = scene;
        this.renderer = renderer;
        this.isNight = false;
        this.environmentBounds = null;
        this.groundY = 0;
        this.onChange = null;

        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFShadowMap;
        // Portas e fantasmas se movem, então a sombra é refeita durante o jogo,
        // mas a cada 2 quadros (main.js), para pesar menos.
        renderer.shadowMap.autoUpdate = false;

        this.mainLight = new THREE.DirectionalLight();
        this.mainLight.castShadow = true;
        const maxTextureSize = renderer.capabilities.maxTextureSize;
        // 1024 pesa bem menos que 2048 e ainda dá sombras nítidas no castelo.
        const resolution = Math.min(1024, maxTextureSize);
        this.mainLight.shadow.mapSize.set(resolution, resolution);
        this.mainLight.shadow.bias = -0.0001;
        this.mainLight.shadow.normalBias = 0.04;
        this.ambientLight = new THREE.AmbientLight();
        scene.add(this.mainLight, this.mainLight.target, this.ambientLight);

        this.shadowHelper = new THREE.CameraHelper(this.mainLight.shadow.camera);
        this.shadowHelper.visible = false;
        scene.add(this.shadowHelper);
        this.setNightMode(false);
    }

    // Calcula os limites das sombras a partir do ambiente, excluindo o plano
    // base para concentrar a resolução do mapa nas estruturas.
    setEnvironment(root, groundY = 0) {
        root.updateWorldMatrix(true, true);
        this.environmentBounds = new THREE.Box3().setFromObject(root);
        this.groundY = groundY;
        this.updateShadowCamera();
    }

    setNightMode(isNight) {
        this.isNight = Boolean(isNight);
        let preset = DAY;
        if (this.isNight) preset = NIGHT;
        this.scene.background = new THREE.Color(preset.background);
        this.mainLight.color.setHex(preset.color);
        this.mainLight.intensity = preset.intensity;
        this.ambientLight.color.setHex(preset.ambientColor);
        this.ambientLight.intensity = preset.ambientIntensity;
        this.lightOffset = preset.offset;
        this.updateShadowCamera();
        if (this.onChange) this.onChange(this.isNight);
    }

    toggle() {
        this.setNightMode(!this.isNight);
    }

    updateShadowCamera() {
        const bounds = this.environmentBounds;
        const center = new THREE.Vector3(0, 10, 0);
        if (bounds && !bounds.isEmpty()) bounds.getCenter(center);
        this.mainLight.target.position.copy(center);
        this.mainLight.position.copy(center).add(this.lightOffset);
        this.mainLight.target.updateMatrixWorld(true);
        this.mainLight.updateMatrixWorld(true);

        const camera = this.mainLight.shadow.camera;
        camera.position.copy(this.mainLight.position);
        camera.lookAt(center);
        camera.updateMatrixWorld(true);
        if (bounds && !bounds.isEmpty()) {
            const viewBounds = new THREE.Box3();
            const direction = center.clone().sub(this.mainLight.position).normalize();
            for (const x of [bounds.min.x, bounds.max.x]) {
                for (const y of [bounds.min.y, bounds.max.y]) {
                    for (const z of [bounds.min.z, bounds.max.z]) {
                        const corner = new THREE.Vector3(x, y, z);
                        viewBounds.expandByPoint(corner.clone().applyMatrix4(camera.matrixWorldInverse));
                        // Inclui o ponto onde a sombra desse canto chega ao chão.
                        const distance = Math.max(0, (this.groundY - y) / direction.y);
                        const groundPoint = corner.clone().addScaledVector(direction, distance);
                        viewBounds.expandByPoint(groundPoint.applyMatrix4(camera.matrixWorldInverse));
                    }
                }
            }
            const margin = 5;
            camera.left = viewBounds.min.x - margin;
            camera.right = viewBounds.max.x + margin;
            camera.bottom = viewBounds.min.y - margin;
            camera.top = viewBounds.max.y + margin;
            camera.near = Math.max(0.1, -viewBounds.max.z - margin);
            camera.far = Math.max(camera.near + 1, -viewBounds.min.z + margin);
        }
        camera.updateProjectionMatrix();
        this.shadowHelper.update();
        this.renderer.shadowMap.needsUpdate = true;
    }

    // Ferramenta de desenvolvimento; desligada durante o jogo.
    showShadowCamera(visible) {
        this.shadowHelper.visible = visible;
    }
}

// Cor de cada cristal: o inimigo i solta o cristal i, que só encaixa no pedestal i.
export const CRYSTAL_COLORS = [0xff3344, 0x33dd66, 0x3388ff, 0xffbb22];

// Cria uma bola lisa e reluzente: Phong com brilho especular forte, translúcida e emissiva.
export function createKeyVisual(color = 0xffcc55) {
    const material = new THREE.MeshPhongMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.4,
        specular: 0xffffff,
        shininess: 120,
        transparent: true,
        opacity: 0.85
    });
    const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.35, 32, 24),
        material
    );
    sphere.castShadow = true;
    sphere.receiveShadow = true;
    const light = new THREE.PointLight(color, 2, 6);
    light.castShadow = false;
    light.position.y = 0.5;
    sphere.add(light);
    return sphere;
}
