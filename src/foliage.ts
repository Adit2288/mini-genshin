import * as THREE from 'three';

/** Build one batch of leaf sprays on the exposed canopy faces of trees and shrubs. */
export class LeafSprays {
  private matrices: THREE.Matrix4[] = [];
  private colors: THREE.Color[] = [];
  constructor(private random: () => number) {}

  collect(model: THREE.Object3D, transform: THREE.Matrix4, blossom: boolean, density: number): void {
    model.updateWorldMatrix(true, true);
    model.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      if (!materials.some(mat => /green|foliage|leaf/i.test(mat.name))) return;
      const positions = node.geometry.getAttribute('position');
      const index = node.geometry.index;
      const count = index?.count ?? positions.count;
      const world = transform.clone().multiply(node.matrixWorld);
      const vertex = (i: number) => new THREE.Vector3()
        .fromBufferAttribute(positions, index ? index.getX(i) : i).applyMatrix4(world);
      for (let i = 0; i + 2 < count; i += 3) {
        const a = vertex(i), ab = vertex(i + 1).sub(a), ac = vertex(i + 2).sub(a);
        const normal = ab.clone().cross(ac);
        const area = normal.length() / 2;
        normal.normalize();
        if (normal.y < (blossom ? -.72 : -.38)) continue;
        const samples = Math.min(9, Math.floor(area * density + this.random()));
        for (let j = 0; j < samples; j++) {
          const t = Math.sqrt(this.random()), u = this.random();
          const sprig = new THREE.Object3D();
          sprig.position.copy(a).addScaledVector(ab, t * (1 - u)).addScaledVector(ac, t * u).addScaledVector(normal, 0.025);
          sprig.rotation.set((this.random() - 0.5) * 1.1, this.random() * Math.PI * 2, this.random() * 0.5);
          sprig.scale.setScalar((blossom ? .92 : .76) + this.random() * 0.48);
          sprig.updateMatrix();
          this.matrices.push(sprig.matrix);
          const tint = blossom ? (this.random() < .42 ? 0xffdfd3 : 0xff95bc) : 0x9abb78;
          this.colors.push(new THREE.Color(tint).multiplyScalar(.8+.28*normal.y+this.random()*.49));
        }
      }
    });
  }

  addTo(scene: THREE.Scene): void {
    if (!this.matrices.length) return;
    const vertices: number[] = [];
    for (let k = 0; k < 3; k++) {
      const a = k * 2.3, c = Math.cos(a), s = Math.sin(a);
      const leaf = [[0, 0, 0], [0.13*c - 0.06*s, 0.07, 0.13*s + 0.06*c],
        [0.32*c, 0.1, 0.32*s], [0.12*c + 0.06*s, 0.04, 0.12*s - 0.06*c]];
      for (const idx of [0, 2, 1, 0, 3, 2]) vertices.push(...leaf[idx]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geo.computeVertexNormals();
    const leaves = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, emissive: 0x160f0b }), this.matrices.length);
    this.matrices.forEach((matrix, i) => {
      leaves.setMatrixAt(i, matrix);
      leaves.setColorAt(i, this.colors[i]);
    });
    scene.add(leaves);
  }
}
