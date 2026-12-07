import * as THREE from 'three';

// Duas skyspheres animadas, uma de dia e uma de noite, feitas com ShaderMaterial.
// Cada uma é uma esfera grande vista por dentro (BackSide) que acompanha a
// câmera, então o céu parece estar infinitamente longe.

// Vertex shader comum às duas esferas: passa a direção do vértice ao fragment.
// Como a esfera fica centrada na câmera, essa direção é a direção do olhar.
const vertexShader = `
varying vec3 vDirection;

void main() {
    vDirection = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Ruído usado pelas nuvens: hash -> ruído suave (value noise) -> soma de oitavas (fbm).
const noiseFunctions = `
float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 4; i++) {
        value += amplitude * noise(p);
        p *= 2.0;
        amplitude *= 0.5;
    }
    return value;
}

// Projeta a direção num "teto" acima da cena: as nuvens perto do
// horizonte ficam menores e mais juntas, como num céu de verdade.
vec2 cloudCoordinates(vec3 direction, float time, vec2 wind) {
    return direction.xz / (direction.y + 0.15) * 1.5 + wind * time;
}
`;

// Céu de dia: degradê azul, sol com halo e nuvens que andam com o vento.
const dayFragmentShader = `
uniform float time;
uniform vec3 sunDirection;
varying vec3 vDirection;
${noiseFunctions}

void main() {
    vec3 direction = normalize(vDirection);
    float height = max(direction.y, 0.0);

    // Degradê do horizonte (claro) ao zênite (azul forte).
    vec3 horizon = vec3(0.75, 0.85, 0.93);
    vec3 zenith = vec3(0.25, 0.48, 0.80);
    vec3 color = mix(horizon, zenith, sqrt(height));

    // Sol: disco pequeno e halo largo em volta da direção da luz.
    float sun = max(dot(direction, sunDirection), 0.0);
    color += vec3(1.0, 0.9, 0.7) * (pow(sun, 8.0) * 0.25 + smoothstep(0.9985, 0.9992, sun));

    // Nuvens brancas, mais densas onde o ruído é alto, sumindo no horizonte.
    if (direction.y > 0.0) {
        float clouds = fbm(cloudCoordinates(direction, time, vec2(0.03, 0.012)));
        clouds = smoothstep(0.5, 0.8, clouds) * smoothstep(0.0, 0.2, direction.y);
        color = mix(color, vec3(1.0), clouds * 0.85);
    }

    // Abaixo do horizonte, uma névoa da cor do horizonte.
    color = mix(color, horizon * 0.9, smoothstep(0.0, -0.1, direction.y));
    gl_FragColor = vec4(color, 1.0);
}
`;

// Céu de noite: degradê azul-escuro, estrelas que piscam, lua e nuvens finas.
const nightFragmentShader = `
uniform float time;
uniform vec3 moonDirection;
varying vec3 vDirection;
${noiseFunctions}

// Hash de três dimensões: decide se uma célula do céu tem estrela.
float hash3(vec3 p) {
    return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
}

void main() {
    vec3 direction = normalize(vDirection);
    float height = max(direction.y, 0.0);

    vec3 horizon = vec3(0.10, 0.15, 0.27);
    vec3 zenith = vec3(0.01, 0.02, 0.07);
    vec3 color = mix(horizon, zenith, sqrt(height));

    // Estrelas: o céu é dividido em células e só 0,7% delas têm uma estrela,
    // desenhada como um ponto no centro da célula, com brilho que oscila no tempo.
    vec3 cell = floor(direction * 120.0);
    float seed = hash3(cell);
    if (seed > 0.993) {
        float distanceToCenter = length(fract(direction * 120.0) - 0.5);
        float twinkle = 0.6 + 0.4 * sin(time * 3.0 + seed * 600.0);
        color += vec3(1.0) * smoothstep(0.35, 0.0, distanceToCenter) * twinkle * smoothstep(0.0, 0.15, direction.y);
    }

    // Lua: disco claro com manchas de ruído e um halo azulado.
    float moon = max(dot(direction, moonDirection), 0.0);
    float disk = smoothstep(0.9990, 0.9994, moon);
    float spots = 0.8 + 0.2 * noise(direction.xz * 400.0);
    color = mix(color, vec3(0.92, 0.94, 1.0) * spots, disk);
    color += vec3(0.4, 0.5, 0.8) * pow(moon, 30.0) * 0.25;

    // Nuvens escuras e lentas passando na frente das estrelas.
    if (direction.y > 0.0) {
        float clouds = fbm(cloudCoordinates(direction, time, vec2(0.015, 0.006)));
        clouds = smoothstep(0.55, 0.85, clouds) * smoothstep(0.0, 0.2, direction.y);
        color = mix(color, vec3(0.16, 0.19, 0.30), clouds * 0.7);
    }

    color = mix(color, horizon * 0.8, smoothstep(0.0, -0.1, direction.y));
    gl_FragColor = vec4(color, 1.0);
}
`;

export class SkySystem {
    constructor(scene) {
        // O raio fica abaixo do far da câmera (200) para a esfera não ser cortada.
        const geometry = new THREE.SphereGeometry(150, 48, 24);

        this.daySky = this.createSphere(geometry, dayFragmentShader, { sunDirection: { value: new THREE.Vector3(0, 1, 0) } });
        this.nightSky = this.createSphere(geometry, nightFragmentShader, { moonDirection: { value: new THREE.Vector3(0, 1, 0) } });
        scene.add(this.daySky, this.nightSky);
    }

    createSphere(geometry, fragmentShader, uniforms) {
        const material = new THREE.ShaderMaterial({
            uniforms: { time: { value: 0 }, ...uniforms },
            vertexShader,
            fragmentShader,
            side: THREE.BackSide,  // a esfera é vista por dentro
            depthWrite: false,     // o céu fica sempre atrás de tudo
            depthTest: false
        });
        const sphere = new THREE.Mesh(geometry, material);
        sphere.renderOrder = -1;   // desenhado antes do resto da cena
        sphere.frustumCulled = false;
        return sphere;
    }

    // Mostra o céu do período atual e alinha o sol ou a lua com a luz principal.
    setNightMode(isNight, lightDirection) {
        this.daySky.visible = !isNight;
        this.nightSky.visible = isNight;
        if (isNight) this.nightSky.material.uniforms.moonDirection.value.copy(lightDirection);
        else this.daySky.material.uniforms.sunDirection.value.copy(lightDirection);
    }

    // Avança a animação e mantém o céu centrado na câmera.
    update(delta, camera) {
        this.daySky.material.uniforms.time.value += delta;
        this.nightSky.material.uniforms.time.value += delta;
        this.daySky.position.copy(camera.position);
        this.nightSky.position.copy(camera.position);
    }
}
