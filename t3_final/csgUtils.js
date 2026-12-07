import * as THREE from 'three';
import { CSG } from './libs/other/CSGMesh.js';

/* ==========================================================
   CSG (Constructive Solid Geometry)
   ----------------------------------------------------------
   Seteiras, portas das torres e o interior oco das torres são
   feitos por subtração:   peça = peça - molde

   Um molde é um Mesh comum: basta posicioná-lo (position/rotation)
   no mesmo referencial da peça e chamar cut().
   ========================================================== */

// Molde de uma abertura em arco: retângulo com topo semicircular, extrudado.
// No referencial do molde: a base fica em y = 0, a largura em x e a
// profundidade em z (centrada na origem).
export function arch(width, height, depth, material) {
    const radius = width / 2;
    const shape = new THREE.Shape();
    shape.moveTo(-radius, 0);
    shape.lineTo(radius, 0);
    shape.lineTo(radius, height);
    shape.absarc(0, height, radius, 0, Math.PI);
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 });
    geometry.translate(0, 0, -depth / 2);
    // A extrusão gera UVs em unidades do mundo; dividir por 4 (o TILE do
    // castle.js) deixa o interior da abertura na escala da parede ao redor.
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4);
    return new THREE.Mesh(geometry, material);
}

// Subtrai os moldes de "mesh" e troca a geometria dele pelo resultado.
// As faces abertas por um molde ficam com o material desse molde, o que
// permite escurecer o interior de uma seteira.
export function cut(mesh, cutters) {
    const materials = [mesh.material];

    // A biblioteca marca cada polígono com um número; aqui ele é o índice do material.
    function solid(object) {
        object.updateMatrix();
        if (!materials.includes(object.material)) materials.push(object.material);
        return CSG.fromMesh(object, materials.indexOf(object.material));
    }

    let result = solid(mesh);
    for (const cutter of cutters) result = result.subtract(solid(cutter));

    mesh.geometry.dispose();
    mesh.geometry = CSG.toMesh(result, mesh.matrix).geometry;
    mesh.material = materials.length > 1 ? materials : materials[0];
    return mesh;
}
