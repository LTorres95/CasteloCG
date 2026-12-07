import * as THREE from 'three';
import { GLTFLoader } from './build/jsm/loaders/GLTFLoader.js';
import Fire from './libs/util/shaders/fire.js';
import { configureMeshes } from './lighting.js';

// Altura da tocha de tamanho 1, em unidades da cena.
const TORCH_HEIGHT = 1.2;

// Tochas de parede: modelo Torch, de Quaternius (Poly Pizza, CC0), com o shader
// de fogo do repositório no lugar da chama sólida e uma luz pontual em cada uma.
export class TorchSystem {
    // spots: lista de { x, y, z, angle, size } calculada pelo castle.js.
    // (x, y, z) é o ponto da parede onde fica a base da tocha; angle é a
    // rotação em y que vira a frente da tocha para fora da parede.
    constructor(scene, spots) {
        this.scene = scene;
        this.torches = [];
        this.timer = new THREE.Timer();
        this.power = 0;

        this.fireTexture = new THREE.TextureLoader().load('assets/textures/fire.png');

        const loader = new GLTFLoader();
        this.ready = loader.loadAsync('assets/environment/torch.glb')
            .then(gltf => this.createTorches(gltf.scene, spots))
            .catch(error => console.error('Erro ao carregar a tocha:', error));
    }

    // Prepara o modelo uma vez e cria uma tocha em cada ponto.
    createTorches(model, spots) {
        this.prepareModel(model);
        spots.forEach((spot, index) => this.createTorch(spot, index));
    }

    // Converte os materiais, mede o modelo e esconde a chama sólida,
    // que será substituída pelo shader de fogo.
    prepareModel(model) {
        configureMeshes(model, true);

        let flame = null;
        model.traverse(child => {
            if (child.isMesh && /fire/i.test(child.material.name)) flame = child;
        });

        model.updateMatrixWorld(true);
        this.model = model;
        this.bounds = new THREE.Box3().setFromObject(model);
        this.flameBounds = new THREE.Box3().setFromObject(flame);
        this.flameCenter = this.flameBounds.getCenter(new THREE.Vector3());
        this.modelScale = TORCH_HEIGHT / (this.bounds.max.y - this.bounds.min.y);

        flame.visible = false;
    }

    // Uma tocha: modelo, fogo e luz dentro de um grupo preso à parede.
    createTorch(spot, index) {
        const scale = this.modelScale * spot.size;
        const bounds = this.bounds;

        // O grupo fica na parede e gira para a frente da tocha (+z) apontar para fora.
        const group = new THREE.Group();
        group.position.set(spot.x, spot.y, spot.z);
        group.rotation.y = spot.angle;

        // O modelo é deslocado para a base tocar o ponto e o suporte encostar na parede.
        const torch = this.model.clone();
        torch.scale.setScalar(scale);
        torch.position.set(0, -bounds.min.y * scale, -bounds.min.z * scale);
        group.add(torch);

        // Fogo: a caixa do shader cresce com o tamanho da tocha. O passo do
        // raio dentro do shader depende de fireScale, então ele acompanha a escala.
        const fire = new Fire(this.fireTexture);
        const fireWidth = 0.45 * spot.size;
        const fireHeight = 0.9 * spot.size;
        fire.scale.set(fireWidth, fireHeight, fireWidth);
        fire.setFileScale(fire.scale.clone());

        // A base do fogo fica onde começava a chama sólida do modelo.
        fire.position.set(
            this.flameCenter.x * scale,
            (this.flameBounds.min.y - bounds.min.y) * scale + fireHeight / 2,
            (this.flameCenter.z - bounds.min.z) * scale
        );
        group.add(fire);

        // Luz pontual laranja logo à frente do fogo, sem sombra.
        const light = new THREE.PointLight(0xff8833, 0, 14 * spot.size);
        light.position.copy(fire.position);
        light.position.z += 0.3 * spot.size;
        group.add(light);

        this.scene.add(group);
        this.torches.push({ fire, light, size: spot.size, phase: index * 1.7 });
    }

    // À noite as tochas iluminam bem mais que de dia.
    setNightMode(isNight) {
        if (isNight) {
            this.power = 12;
        } else {
            this.power = 3;
        }
    }

    // Anima o fogo e faz a luz tremular com duas senoides fora de fase.
    update() {
        for (const torch of this.torches) {
            torch.fire.update(this.timer);
            const time = this.timer.getElapsed();
            const flicker = 0.85 + 0.1 * Math.sin(time * 13 + torch.phase) + 0.05 * Math.sin(time * 29 + torch.phase * 2);
            torch.light.intensity = this.power * torch.size * flicker;
        }
    }
}
