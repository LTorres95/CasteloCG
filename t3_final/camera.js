import * as THREE from 'three';
import { PointerLockControls } from './build/jsm/controls/PointerLockControls.js';
import { OrbitControls } from './build/jsm/controls/OrbitControls.js';
import { tryMove, updateHeight, jump } from './collision.js';

const MAX_MOVEMENT_TIME = 1 / 30;

export class CameraController {
    constructor(camera, renderer, scene) {
        this.camera = camera;
        this.renderer = renderer;
        this.scene = scene;

        this.isOrbiting = false;

        // Impede o uso dos controles antes do início da partida.
        this.gameStarted = false;
        
        this.savedPosition = new THREE.Vector3();
        this.savedRotation = new THREE.Quaternion();

        this.fpsControls = new PointerLockControls(camera, renderer.domElement);

        this.orbitControls = new OrbitControls(camera, renderer.domElement);
        this.orbitControls.enabled = false;

        this.orbitControls.enableDamping = true;
        this.orbitControls.dampingFactor = 0.08;

        this.orbitControls.minDistance = 20;
        this.orbitControls.maxDistance = 150;

        this.orbitControls.maxPolarAngle = Math.PI / 2;
        this.orbitControls.panSpeed = 1.5;

        this.createCrosshair();

        this.moveForward = false;
        this.moveBackward = false;
        this.moveLeft = false;
        this.moveRight = false;
        
        this.pressedKeys = new Set();
        this.velocity = new THREE.Vector3();
        this.direction = new THREE.Vector3();

        // Velocidade de deslocamento em unidades por segundo.
        this.velocidadeNormal = 10.0;
        this.multiplicadorCorrida = 1.5;
        this.correndo = false;
        this.jumpRequested = false;

        this.camera.position.set(0, 1.6, 5);

        this.initEvents();
    }

    createCrosshair() {
        const material = new THREE.MeshBasicMaterial({ color: 0xff0000, depthTest: false, depthWrite: false });
        
        const gap = 0.003;        
        const length = 0.006;     
        const thickness = 0.0015; 

        this.crosshair = new THREE.Group();

        const topGeo = new THREE.BoxGeometry(thickness, length, 0.001);
        const topMesh = new THREE.Mesh(topGeo, material);
        topMesh.position.set(0, gap + length / 2, 0);
        topMesh.renderOrder = 999;

        const bottomGeo = new THREE.BoxGeometry(thickness, length, 0.001);
        const bottomMesh = new THREE.Mesh(bottomGeo, material);
        bottomMesh.position.set(0, -(gap + length / 2), 0);
        bottomMesh.renderOrder = 999;

        const leftGeo = new THREE.BoxGeometry(length, thickness, 0.001);
        const leftMesh = new THREE.Mesh(leftGeo, material);
        leftMesh.position.set(-(gap + length / 2), 0, 0);
        leftMesh.renderOrder = 999;

        const rightGeo = new THREE.BoxGeometry(length, thickness, 0.001);
        const rightMesh = new THREE.Mesh(rightGeo, material);
        rightMesh.position.set(gap + length / 2, 0, 0);
        rightMesh.renderOrder = 999;

        this.crosshair.add(topMesh, bottomMesh, leftMesh, rightMesh);
        
        this.crosshair.position.set(0, 0, -1);
        
        this.camera.add(this.crosshair);
        this.scene.add(this.camera);
    }

    initEvents() {
        this.renderer.domElement.addEventListener('click', () => {
            if (this.gameStarted && !this.isOrbiting) {
                this.fpsControls.lock();
            }
        });

        document.addEventListener('keydown', (event) => this.onKeyDown(event));
        document.addEventListener('keyup', (event) => this.onKeyUp(event));
        this.fpsControls.addEventListener('unlock', () => this.resetMovement());
        window.addEventListener('blur', () => this.resetMovement());
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this.resetMovement();
        });
    }

    resetMovement() {
        this.pressedKeys.clear();
        this.moveForward = false;
        this.moveBackward = false;
        this.moveLeft = false;
        this.moveRight = false;
        this.correndo = false;
        this.jumpRequested = false;
        this.velocity.set(0, 0, 0);
    }

    onKeyDown(event) {
        if (!this.gameStarted) return;

        if (event.code !== 'KeyC' && (this.isOrbiting || !this.fpsControls.isLocked)) return;

        this.pressedKeys.add(event.code);
        this.updateMovementKeys();

        switch (event.code) {
            case 'KeyC':
                if (!event.repeat) {
                    this.toggleCameraMode();
                }
                break;

            case 'Space':
                if (!event.repeat && !this.isOrbiting && this.fpsControls.isLocked) {
                    this.jumpRequested = true;
                }
                event.preventDefault();
                break;
        }
    }

    onKeyUp(event) {
        this.pressedKeys.delete(event.code);
        this.updateMovementKeys();
    }

    updateMovementKeys() {
        // Soltar W não cancela a seta para cima que continua pressionada.
        this.moveForward = this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp');
        this.moveBackward = this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown');
        this.moveLeft = this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft');
        this.moveRight = this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight');
        this.correndo = this.pressedKeys.has('ShiftLeft') || this.pressedKeys.has('ShiftRight');
    }

    getPlayerPosition() {
        if (this.isOrbiting) return this.savedPosition;
        return this.camera.position;
    }

    toggleCameraMode() {
        this.resetMovement();
        this.isOrbiting = !this.isOrbiting;

        if (this.isOrbiting) {
            this.savedPosition.copy(this.camera.position);
            this.savedRotation.copy(this.camera.quaternion);

            this.fpsControls.unlock();

            this.orbitControls.target.set(0, 8, 0);

            this.camera.position.set(0, 45, 75);

            this.orbitControls.enabled = true;
            this.orbitControls.update();

            this.crosshair.visible = false;

        } else {
            this.orbitControls.enabled = false;

            this.camera.position.copy(this.savedPosition);

            this.camera.quaternion.copy(this.savedRotation);

            this.crosshair.visible = true;

            this.fpsControls.lock();
        }
    }

    updateMovement(delta, collidables) {
        // Um engasgo não deve virar um grande deslocamento no quadro seguinte.
        const dt = Math.min(delta, MAX_MOVEMENT_TIME);
        this.direction.set(
            Number(this.moveRight) - Number(this.moveLeft),
            0,
            Number(this.moveForward) - Number(this.moveBackward)
        ).normalize();

        if (this.direction.lengthSq() === 0) {
            this.velocity.set(0, 0, 0);
            return;
        }

        let speed;
        if (this.correndo) {
            speed = this.velocidadeNormal * this.multiplicadorCorrida;
        } else {
            speed = this.velocidadeNormal;
        }
        this.velocity.copy(this.direction).multiplyScalar(speed);

        // PointerLockControls usa a matriz local para obter os eixos de movimento.
        this.camera.updateMatrix();
        tryMove(this.camera, d => this.fpsControls.moveRight(this.velocity.x * d), dt, collidables);
        tryMove(this.camera, d => this.fpsControls.moveForward(this.velocity.z * d), dt, collidables);
    }

    update(delta, collidables = []) {
        if (!Number.isFinite(delta) || delta <= 0) return;

        if (this.isOrbiting) {
            this.orbitControls.update();
            return;
        }

        if (this.jumpRequested && this.fpsControls.isLocked) {
            jump(this.camera, collidables);
        }
        this.jumpRequested = false;

        if (this.fpsControls.isLocked) {
            this.updateMovement(delta, collidables);
        } else {
            this.resetMovement();
        }

        updateHeight(this.camera, delta, collidables);
    }
}
