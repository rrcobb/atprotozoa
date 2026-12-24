// WebGPU plumbing: bake the bowl's contents, then draw one full-screen triangle per frame.
import { BLIT, BAKE, MAIN } from "./shaders.js";
import { RIGS, CAP, GRID, STRIDE, DROP_FLOATS, packDrops } from "./sim.js";

const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

async function compile(device, code, label) {
  const mod = device.createShaderModule({ code, label });
  const info = await mod.getCompilationInfo();
  const errs = info.messages.filter((m) => m.type === "error");
  if (errs.length) throw new Error(`${label} shader: ` + errs.map((m) => `line ${m.lineNum}: ${m.message}`).join(" | "));
  return mod;
}

export async function createRenderer(canvas, { coarse = false } = {}) {
  if (!navigator.gpu) throw new Error("This browser has no WebGPU (try Chrome, Edge, Safari 26 or Firefox 141+).");
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("No WebGPU adapter available on this device.");
  const device = await adapter.requestDevice();
  const format = navigator.gpu.getPreferredCanvasFormat();
  const ctx = canvas.getContext("webgpu");
  ctx.configure({ device, format, alphaMode: "opaque" });

  const [blitMod, bakeMod, mainMod] = await Promise.all([compile(device, BLIT, "blit"), compile(device, BAKE, "bake"), compile(device, MAIN, "main")]);
  device.pushErrorScope("validation");
  const mk = (module, fmt, label) => device.createRenderPipeline({
    label, layout: "auto",
    vertex: { module, entryPoint: "vs" },
    fragment: { module, entryPoint: "fs", targets: [{ format: fmt }] },
    primitive: { topology: "triangle-list" },
  });
  const blitPipe = mk(blitMod, "rgba16float", "blit");
  const bakePipe = mk(bakeMod, "rgba16float", "bake");
  const mainPipe = mk(mainMod, format, "main");
  const perr = await device.popErrorScope();
  if (perr) throw new Error("pipeline: " + perr.message);
  device.addEventListener("uncapturederror", (e) => { renderer.onerror?.(e.error.message); });

  const N = coarse ? 1024 : 2048;
  const mips = Math.log2(N) + 1;
  const mkTex = () => device.createTexture({
    size: [N, N], format: "rgba16float", mipLevelCount: mips,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
  });
  const bed = mkTex(), garnish = mkTex();
  const sampler = device.createSampler({ magFilter: "linear", minFilter: "linear", mipmapFilter: "linear" });
  const bakeU = [0, 1].map(() => device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }));

  const dropBuf = new Float32Array(CAP * DROP_FLOATS);
  const cellBuf = new Uint32Array(GRID * GRID * STRIDE);
  const dropGpu = device.createBuffer({ size: dropBuf.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const cellGpu = device.createBuffer({ size: cellBuf.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const uni = new Float32Array(48 * 4);
  const uniGpu = device.createBuffer({ size: uni.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const mainBind = device.createBindGroup({
    layout: mainPipe.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: uniGpu } },
      { binding: 1, resource: { buffer: dropGpu } },
      { binding: 2, resource: { buffer: cellGpu } },
      { binding: 3, resource: bed.createView() },
      { binding: 4, resource: garnish.createView() },
      { binding: 5, resource: sampler },
    ],
  });

  function bake(seed) {
    const enc = device.createCommandEncoder();
    [bed, garnish].forEach((tex, layer) => {
      device.queue.writeBuffer(bakeU[layer], 0, new Float32Array([(seed % 9973) / 100, layer, N, 0]));
      const bg = device.createBindGroup({ layout: bakePipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: bakeU[layer] } }] });
      const view = (l) => tex.createView({ baseMipLevel: l, mipLevelCount: 1 });
      let pass = enc.beginRenderPass({ colorAttachments: [{ view: view(0), loadOp: "clear", clearValue: { r: 0, g: 0, b: 0, a: 0 }, storeOp: "store" }] });
      pass.setPipeline(bakePipe); pass.setBindGroup(0, bg); pass.draw(3); pass.end();
      for (let l = 1; l < mips; l++) {
        const bgm = device.createBindGroup({ layout: blitPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: view(l - 1) }, { binding: 1, resource: sampler }] });
        pass = enc.beginRenderPass({ colorAttachments: [{ view: view(l), loadOp: "clear", clearValue: { r: 0, g: 0, b: 0, a: 0 }, storeOp: "store" }] });
        pass.setPipeline(blitPipe); pass.setBindGroup(0, bgm); pass.draw(3); pass.end();
      }
    });
    device.queue.submit([enc.finish()]);
  }

  // p: { sim, cam, time, theta, dof, depth, gain, heat, exposure, rig, rigElev, rigAz }
  function render(p) {
    const rig = RIGS.find((r) => r.id === p.rig) || RIGS[0];
    const w = canvas.width, h = canvas.height;
    const set = (i, a, b = 0, c = 0, d = 0) => { uni[i * 4] = a; uni[i * 4 + 1] = b; uni[i * 4 + 2] = c; uni[i * 4 + 3] = d; };
    const cam = p.cam;
    set(0, ...cam.origin, p.time);
    set(1, ...cam.right, w / h);
    set(2, ...cam.up, cam.tanH);
    set(3, ...cam.fwd, p.theta);
    set(4, w, h, p.dof, p.heat);
    const el = (p.rigElev * Math.PI) / 180, az = (p.rigAz * Math.PI) / 180;
    set(5, p.depth, 0.3, p.gain, rig.shapes.length);
    set(6, Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el));
    set(7, ...rig.ambient, p.exposure);
    // caustic weights: radiance times solid angle, normalised so the room sums to 1
    const area = (s) => (s.t === "disc" ? Math.PI * s.hx * s.hx : 4 * Math.min(s.hx, 1.2) * s.hy);
    const raw = rig.shapes.map((s) => lum(s.c) * s.k * area(s));
    const tot = raw.reduce((a, b) => a + b, 0) || 1;
    let sum = [0, 0, 0];
    rig.shapes.forEach((s, i) => {
      set(8 + i, s.x, s.y, s.hx, s.hy);
      set(20 + i, s.c[0] * s.k, s.c[1] * s.k, s.c[2] * s.k, s.t === "disc" ? 1 : 0);
      const wt = raw[i] / tot / lum(s.c);
      const c = [s.c[0] * wt, s.c[1] * wt, s.c[2] * wt];
      set(32 + i, ...c);
      sum = sum.map((v, j) => v + c[j]);
    });
    set(44, ...sum);
    packDrops(p.sim, dropBuf, cellBuf);
    device.queue.writeBuffer(uniGpu, 0, uni);
    device.queue.writeBuffer(dropGpu, 0, dropBuf);
    device.queue.writeBuffer(cellGpu, 0, cellBuf);
    const enc = device.createCommandEncoder();
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: "clear", clearValue: { r: 0, g: 0, b: 0, a: 1 }, storeOp: "store" }] });
    pass.setPipeline(mainPipe); pass.setBindGroup(0, mainBind); pass.draw(3); pass.end();
    device.queue.submit([enc.finish()]);
  }

  const renderer = { device, bake, render, onerror: null };
  device.lost.then((i) => renderer.onerror?.("GPU device lost: " + i.message));
  return renderer;
}
