import * as THREE from 'three';

// Colisão por coordenadas e medidas cadastradas em castle.js.
// Cap. 3: transformar entre coordenadas locais e mundiais.
// Cap. 4: atualizar posições no tempo e interpolar a câmera.
const EYE_HEIGHT = 1.6;
const BODY_HEIGHT = 1.8;
const BODY_RADIUS = 0.3;
const MAX_STEP_HEIGHT = 1;
const EPSILON = 0.005;
const MOVEMENT_STEP = 0.1;
const MAX_FRAME_TIME = 0.1;
const MAX_HORIZONTAL_SPEED = 20;
const GRAVITY = 20;
const MAX_FALL_SPEED = 20;
const JUMP_SPEED = 8;
const HEIGHT_RESPONSE = 12;
// Subida em rampa: a câmera sobe em linha reta, a uma velocidade proporcional
// à velocidade horizontal. 0,8 é um pouco mais íngreme que as escadas
// (0,73 no pátio e 0,75 nas casas), então a câmera acompanha os degraus.
const RAMP_SLOPE = 0.8;
const MIN_RISE_SPEED = 3;   // parado (ex.: empurrado para cima), ainda sobe
// Na subida a câmera já mira o degrau seguinte, olhando este tanto à frente
// na direção do movimento: assim ela sobe antes, como numa rampa.
const RAMP_LOOKAHEAD = 0.6;
const ANIMATION_STEP = 1 / 120;
const TAU = 2 * Math.PI;
const states = new WeakMap();
const worldCache = new WeakMap();
const edge = BODY_RADIUS;
const FOOT_POINTS = [[0,0],[edge,0],[-edge,0],[0,edge],[0,-edge],
    [edge,edge],[edge,-edge],[-edge,edge],[-edge,-edge]];

function getState(camera) {
    if (!states.has(camera)) {
        const y = camera.position.y - EYE_HEIGHT;
        states.set(camera, { feetY:y, filteredY:y, visualY:y,
            heightResponse:HEIGHT_RESPONSE, horizontalSpeed:0, moveDirection:new THREE.Vector3(), pendingMove:new THREE.Vector3(),
            falling:false, fallSpeed:0 });
    }
    return states.get(camera);
}

// Os descritores contêm apenas medidas. A matriz acompanha portas móveis.
function prepareWorld(roots) {
    const world = [];
    const visited = new Set();
    for (const root of roots) {
        root.updateWorldMatrix(true, true);
        root.traverse(object => {
            if (visited.has(object) || object.userData.collidable === false) return;
            visited.add(object);
            let parts = object.userData.colliderParts;
            if (!parts && object.userData.collider) {
                parts = [{ shape:object.userData.collider, matrix:new THREE.Matrix4() }];
            }
            if (!parts) return;
            let cached = worldCache.get(object);
            if (!cached) { cached = []; worldCache.set(object, cached); }
            for (let index = 0; index < parts.length; index++) {
                const part = parts[index];
                const matrix = new THREE.Matrix4().multiplyMatrices(object.matrixWorld, part.matrix);
                if (cached[index] && cached[index].shape === part.shape && cached[index].matrix.equals(matrix)) {
                    world.push(cached[index]);
                    continue;
                }
                const inverse = matrix.clone().invert();
                // Um ponto acima e outro abaixo permitem consultar alturas
                // mesmo em uma rampa ou na tampa inclinada da escotilha.
                const direction = new THREE.Vector3(0,-1,0).transformDirection(inverse);
                const entry = { shape:part.shape, matrix, inverse, direction };
                entry.limits = measureLimits(entry);
                cached[index] = entry;
                world.push(entry);
            }
        });
    }
    return world;
}

// Limites numéricos apenas para descartar peças distantes rapidamente.
function measureLimits(entry) {
    const s = entry.shape;
    let xs, zs;
    if (s.type === 'box') { xs = [-s.width/2,s.width/2]; zs = [-s.depth/2,s.depth/2]; }
    else if (s.points) {
        xs = [Math.min(...s.points.map(p=>p[0])),Math.max(...s.points.map(p=>p[0]))];
        zs = [Math.min(...s.points.map(p=>p[1])),Math.max(...s.points.map(p=>p[1]))];
    } else { xs = [-s.radius,s.radius]; zs = [-s.radius,s.radius]; }
    const limits = { minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity,minZ:Infinity,maxZ:-Infinity };
    for (const x of xs) for (const z of zs) for (const y of [s.bottom,s.top]) {
        const p = new THREE.Vector3(x,y+(s.slopeZ||0)*z,z).applyMatrix4(entry.matrix);
        limits.minX=Math.min(limits.minX,p.x); limits.maxX=Math.max(limits.maxX,p.x);
        limits.minY=Math.min(limits.minY,p.y); limits.maxY=Math.max(limits.maxY,p.y);
        limits.minZ=Math.min(limits.minZ,p.z); limits.maxZ=Math.max(limits.maxZ,p.z);
    }
    return limits;
}

function nearby(entry,x,z,margin=0) {
    const b=entry.limits;
    return x>=b.minX-margin-EPSILON && x<=b.maxX+margin+EPSILON
        && z>=b.minZ-margin-EPSILON && z<=b.maxZ+margin+EPSILON;
}

function angleFrom(angle, start) {
    return ((angle - start) % TAU + TAU) % TAU;
}

function inside(shape, x, z) {
    if (shape.type === 'box') {
        return Math.abs(x) <= shape.width / 2 + EPSILON
            && Math.abs(z) <= shape.depth / 2 + EPSILON;
    }
    if (shape.type === 'circle' || shape.type === 'sector') {
        const r = Math.hypot(x,z);
        if (r > shape.radius + EPSILON || r < (shape.innerRadius || 0) - EPSILON) return false;
        if (shape.type === 'circle') return true;
        return angleFrom(Math.atan2(z,x),shape.start) <= shape.end-shape.start+EPSILON;
    }
    // Contorno de pisos irregulares: conta os cruzamentos na direção X.
    let result = false;
    const points = shape.points;
    for (let i=0,j=points.length-1;i<points.length;j=i++) {
        const [x1,z1]=points[i], [x2,z2]=points[j];
        if ((z1>z)!==(z2>z) && x < (x2-x1)*(z-z1)/(z2-z1)+x1) result=!result;
    }
    return result;
}

function closestOnSegment(x,z,a,b) {
    const dx=b[0]-a[0], dz=b[1]-a[1];
    const length=dx*dx+dz*dz;
    let t=0;
    if (length>0) t=THREE.MathUtils.clamp(((x-a[0])*dx+(z-a[1])*dz)/length,0,1);
    return [a[0]+t*dx,a[1]+t*dz];
}

// Ponto da borda mais próximo, usando retas, distâncias e ângulos.
function closestBoundary(shape,x,z) {
    const candidates=[];
    if (shape.type==='box' || shape.type==='polygon') {
        let points=shape.points;
        if (shape.type==='box') {
            const w=shape.width/2,d=shape.depth/2;
            points=[[-w,-d],[w,-d],[w,d],[-w,d]];
        }
        for(let i=0;i<points.length;i++) {
            candidates.push(closestOnSegment(x,z,points[i],points[(i+1)%points.length]));
        }
    } else {
        let angle=Math.atan2(z,x);
        if(shape.type==='sector' && angleFrom(angle,shape.start)>shape.end-shape.start) {
            const a=[shape.radius*Math.cos(shape.start),shape.radius*Math.sin(shape.start)];
            const b=[shape.radius*Math.cos(shape.end),shape.radius*Math.sin(shape.end)];
            if(Math.hypot(x-a[0],z-a[1])<Math.hypot(x-b[0],z-b[1])) angle=shape.start;
            else angle=shape.end;
        }
        candidates.push([shape.radius*Math.cos(angle),shape.radius*Math.sin(angle)]);
        if(shape.innerRadius) candidates.push([shape.innerRadius*Math.cos(angle),shape.innerRadius*Math.sin(angle)]);
        if(shape.type==='sector' && shape.end-shape.start<TAU-EPSILON) {
            for(const a of [shape.start,shape.end]) {
                const r=shape.innerRadius || 0;
                candidates.push(closestOnSegment(x,z,[r*Math.cos(a),r*Math.sin(a)],
                    [shape.radius*Math.cos(a),shape.radius*Math.sin(a)]));
            }
        }
    }
    let best=candidates[0],distance=Infinity;
    for(const p of candidates) {
        const d=Math.hypot(x-p[0],z-p[1]);
        if(d<distance){distance=d;best=p;}
    }
    return {x:best[0],z:best[1],distance};
}

// Interseção de uma coluna vertical com a altura cadastrada do piso.
// Não consulta a geometria renderizada e não usa Raycaster.
function surfaceHeight(entry,x,z,fromY,bottom=false) {
    const s=entry.shape;
    const local=new THREE.Vector3(x,fromY,z).applyMatrix4(entry.inverse);
    const slope=s.slopeZ || 0;
    let level=s.top;
    if(bottom) level=s.bottom;
    const denominator=entry.direction.y-slope*entry.direction.z;
    if(Math.abs(denominator)<1e-8) return null;
    const t=(level+slope*local.z-local.y)/denominator;
    local.addScaledVector(entry.direction,t);
    if(!inside(s,local.x,local.z)) return null;
    return local.applyMatrix4(entry.matrix).y;
}

function findSupport(position,fromY,world) {
    let highest=null;
    for(const entry of world) {
        if(entry.shape.support===false) continue;
        if(!nearby(entry,position.x,position.z,BODY_RADIUS) || entry.limits.minY>fromY+EPSILON) continue;
        for(const [dx,dz] of FOOT_POINTS) {
            const y=surfaceHeight(entry,position.x+dx,position.z+dz,fromY);
            if(y!==null && y<=fromY+EPSILON && (highest===null || y>highest)) highest=y;
        }
    }
    return highest;
}

// O vão da torre é definido por largura, altura e direção local +X.
function passesOpening(shape,p,feet,head,radius) {
    if(!shape.opening) return false;
    const o=shape.opening;
    if(p.x<0 || Math.abs(p.z)+radius>o.width/2) return false;
    const side=Math.abs(p.z)+radius;
    const arch=Math.sqrt(Math.max(0,(o.width/2)**2-side**2));
    return feet>=o.bottom-EPSILON && head<=o.top+arch-EPSILON;
}

function contact(entry,position,feetY) {
    const s=entry.shape;
    if(s.solid===false) return null;
    if(!nearby(entry,position.x,position.z,BODY_RADIUS)) return null;
    if(feetY>=entry.limits.maxY-EPSILON || feetY+BODY_HEIGHT<=entry.limits.minY+EPSILON) return null;
    // Na escotilha, o eixo Y local gira junto com a dobradiça.
    // Compara os intervalos do corpo e da tampa nesse eixo e afasta
    // horizontalmente, sem ler a malha visual.
    const axis = new THREE.Vector3().setFromMatrixColumn(entry.matrix, 1).normalize();
    if(s.panel && Math.hypot(axis.x,axis.z)>0.05) {
        const middle=new THREE.Vector3(position.x,feetY+BODY_HEIGHT/2,position.z).applyMatrix4(entry.inverse);
        const tilt=Math.hypot(axis.x,axis.z);
        const reach=BODY_RADIUS+BODY_HEIGHT/2*tilt;
        if(!inside(s,middle.x,middle.z) && closestBoundary(s,middle.x,middle.z).distance>reach) return null;
        const half=BODY_HEIGHT/2*Math.abs(axis.y)+BODY_RADIUS*tilt;
        if(middle.y-half>=s.top || middle.y+half<=s.bottom) return null;
        let distance=s.top+half-middle.y+EPSILON;
        if(middle.y<(s.top+s.bottom)/2) distance=s.bottom-half-middle.y-EPSILON;
        return new THREE.Vector3(axis.x,0,axis.z).multiplyScalar(distance/(tilt*tilt));
    }
    const feet=new THREE.Vector3(position.x,feetY,position.z).applyMatrix4(entry.inverse);
    const head=new THREE.Vector3(position.x,feetY+BODY_HEIGHT,position.z).applyMatrix4(entry.inverse);
    const slope=s.slopeZ || 0;
    const low=s.bottom+slope*feet.z, high=s.top+slope*feet.z;
    // Nos apoios inclinados, a margem cobre a variação sob os pés.
    const slopeMargin=Math.abs(slope)*BODY_RADIUS;
    if(head.y<=low+EPSILON || feet.y>=high-EPSILON-slopeMargin) return null;
    if(passesOpening(s,feet,feet.y,head.y,BODY_RADIUS)) return null;
    const nearest=closestBoundary(s,feet.x,feet.z);
    const isInside=inside(s,feet.x,feet.z);
    if(!isInside && nearest.distance>=BODY_RADIUS) return null;
    let dx=feet.x-nearest.x,dz=feet.z-nearest.z;
    if(isInside){dx=-dx;dz=-dz;}
    const length=Math.hypot(dx,dz);
    if(length<EPSILON*0.01) return null;
    let distance=BODY_RADIUS-nearest.distance+EPSILON;
    if(isInside) distance=BODY_RADIUS+nearest.distance+EPSILON;
    const localShift=new THREE.Vector3(dx/length*distance,0,dz/length*distance);
    const origin=new THREE.Vector3().applyMatrix4(entry.matrix);
    const shift=localShift.applyMatrix4(entry.matrix).sub(origin);
    shift.y=0;
    return shift;
}

function bodyFits(position, feetY, world) {
    for (const entry of world) {
        if (contact(entry, position, feetY)) return false;
    }
    return true;
}

function slide(position, feetY, world) {
    const result = position.clone();
    for (let pass = 0; pass < 8; pass++) {
        let correction = null;
        for (const entry of world) {
            const shift = contact(entry, result, feetY);
            if (shift && (!correction || shift.lengthSq() < correction.lengthSq())) {
                correction = shift;
            }
        }
        if (!correction) return result;
        result.add(correction);
    }
    if (bodyFits(result, feetY, world)) return result;
    return null;
}

function beginFall(state) {
    state.falling = true;
    state.fallSpeed = 0;
}

function followSupport(state, support) {
    if (support === null || state.feetY - support > MAX_STEP_HEIGHT + EPSILON) {
        beginFall(state);
        return false;
    }
    state.feetY = support;
    return true;
}

function moveStep(camera, step, state, world) {
    const target = camera.position.clone().add(step);
    let feetY = state.feetY;
    if (!state.falling) {
        const support = findSupport(target, feetY + MAX_STEP_HEIGHT + EPSILON, world);
        if (support !== null && support > feetY + EPSILON
            && support - feetY <= MAX_STEP_HEIGHT + EPSILON
            && bodyFits(target, support, world)) {
            feetY = support;
        }
    }
    const resolved = slide(target, feetY, world);
    if (!resolved) return;
    camera.position.x = resolved.x;
    camera.position.z = resolved.z;
    state.feetY = feetY;
    if (!state.falling) {
        followSupport(state, findSupport(resolved, feetY + EPSILON, world));
    }
}

// Mantém a interface de camera.js e junta o deslocamento lateral ao frontal.
export function tryMove(camera, moveFn, delta, collidables) {
    const state = getState(camera);
    const before = camera.position.clone();
    moveFn(delta);
    const step = camera.position.clone().sub(before);
    camera.position.copy(before);
    step.y = 0;
    if (!Number.isFinite(delta) || delta <= 0 || delta > MAX_FRAME_TIME
        || !Number.isFinite(step.lengthSq())) return;
    state.pendingMove.add(step);
}

function applyMovement(camera, state, delta, world) {
    const step = state.pendingMove.clone();
    state.pendingMove.set(0, 0, 0);
    step.clampLength(0, MAX_HORIZONTAL_SPEED * delta);
    const distance = step.length();
    state.horizontalSpeed = distance / delta;
    if (distance > 1e-6) state.moveDirection.copy(step).normalize();
    const response = HEIGHT_RESPONSE * Math.max(1, distance / delta / 10);
    state.heightResponse = THREE.MathUtils.lerp(
        state.heightResponse, response, 1 - Math.exp(-8 * delta)
    );
    const count = Math.max(1, Math.ceil(distance / MOVEMENT_STEP));
    step.divideScalar(count);
    if (distance <= 1e-6) return;
    for (let i = 0; i < count; i++) {
        moveStep(camera, step, state, world);
    }
}

// A lógica reconhece o novo degrau antes de a câmera terminar a interpolação.
function animateHeight(state, dt, targetY) {
    // Subindo: rampa linear até o alvo (o degrau seguinte, se houver).
    // A curva exponencial deixava a câmera atrasada, quase 1 m abaixo da
    // altura certa, como se afundasse nos degraus.
    if (targetY > state.visualY) {
        const riseSpeed = Math.max(MIN_RISE_SPEED, state.horizontalSpeed * RAMP_SLOPE);
        state.visualY = Math.min(targetY, state.visualY + riseSpeed * dt);
        state.filteredY = state.visualY;
        return;
    }

    // Descendo: mantém a suavização exponencial (até o alvo, que só difere
    // dos pés enquanto há um degrau mais alto logo à frente).
    const alpha = 1 - Math.exp(-state.heightResponse * dt);
    state.filteredY = THREE.MathUtils.lerp(state.filteredY, targetY, alpha);
    state.visualY = THREE.MathUtils.lerp(state.visualY, state.filteredY, alpha);
    if (Math.abs(state.filteredY - targetY) < 0.001
        && Math.abs(state.visualY - targetY) < 0.001) {
        state.filteredY = targetY;
        state.visualY = targetY;
    }
}

export function jump(camera, collidables = []) {
    const state = getState(camera);
    if (state.falling) return false;
    const world = prepareWorld(collidables);
    const support = findSupport(camera.position, state.feetY + EPSILON, world);
    if (support === null || Math.abs(state.feetY - support) > EPSILON) return false;
    state.falling = true;
    state.fallSpeed = -JUMP_SPEED;
    return true;
}

// Altura que a câmera deve alcançar: a dos pés ou, andando, a do degrau
// logo à frente, se ele for mais alto e der para subir.
function rampTarget(position, state, world) {
    if (state.horizontalSpeed < 0.1) return state.feetY;

    const ahead = position.clone().addScaledVector(state.moveDirection, RAMP_LOOKAHEAD);
    const support = findSupport(ahead, state.feetY + MAX_STEP_HEIGHT + EPSILON, world);
    if (support === null || support <= state.feetY) return state.feetY;
    return support;
}

function updateVertical(position, state, dt, world) {
    const support = findSupport(position, state.feetY + EPSILON, world);
    if (!state.falling && followSupport(state, support)) {
        animateHeight(state, dt, rampTarget(position, state, world));
        return;
    }
    state.fallSpeed = Math.min(MAX_FALL_SPEED, state.fallSpeed + GRAVITY * dt);
    let nextY = state.feetY - state.fallSpeed * dt;
    if (state.fallSpeed < 0) {
        // O teto vem da altura inferior cadastrada.
        for (const entry of world) {
            for (const [dx, dz] of FOOT_POINTS) {
                const ceiling = surfaceHeight(
                    entry, position.x + dx, position.z + dz,
                    state.feetY + BODY_HEIGHT, true
                );
                if (ceiling !== null && ceiling >= state.feetY + BODY_HEIGHT - EPSILON
                    && ceiling < nextY + BODY_HEIGHT) {
                    nextY = ceiling - BODY_HEIGHT - EPSILON;
                    state.fallSpeed = 0;
                }
            }
        }
        state.feetY = nextY;
    } else if (support !== null && nextY <= support) {
        state.feetY = support;
        state.falling = false;
        state.fallSpeed = 0;
    } else {
        state.feetY = nextY;
    }
    state.filteredY = state.feetY;
    state.visualY = state.feetY;
}

export function updateHeight(camera, delta, collidables) {
    if (!Number.isFinite(delta) || delta <= 0) return;
    const state = getState(camera);
    const world = prepareWorld(collidables);
    const duration = Math.min(delta, MAX_FRAME_TIME);
    applyMovement(camera, state, duration, world);
    const resolved = slide(camera.position, state.feetY, world);
    if (resolved) {
        camera.position.x = resolved.x;
        camera.position.z = resolved.z;
    }
    const count = Math.max(1, Math.ceil(duration / ANIMATION_STEP));
    const dt = duration / count;
    for (let i = 0; i < count; i++) {
        updateVertical(camera.position, state, dt, world);
    }
    camera.position.y = state.visualY + EYE_HEIGHT;
}
