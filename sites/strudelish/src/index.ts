// Stateless MCP server over streamable HTTP (POST /mcp, JSON-RPC 2.0), anonymous.
// Everything else is served from the static assets.
// @ts-nocheck — the engine is plain JS shared with the browser.
import { parseProgram, events, midiName, cycleToSec, cyclesWithin, describeTempo, DRUMS, SOUNDS, MAX_CODE, MAX_LOOP, MAX_TRACKS } from '../public/lib/engine.js';
import { roll } from '../public/lib/roll.js';
import { renderAudio, wavBytes, base64 } from '../public/lib/synth.js';

export interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
}

const ORIGIN = 'https://strudelish.bisks.net';
// 16 kHz mono keeps a response a few hundred KB; hats lose the top octave, drums stay readable.
const SR = 16000;
// Audio is capped by response size (base64 WAV inside one JSON-RPC reply), not taste.
const MAX_AUDIO_SECONDS = 20;

const GUIDE = `strudelish: a small live-coding language (strudel/tidal-style mini-notation).

PROGRAM = lines of text:
  cpm=30                      cycles per minute at the start (default 30 = one cycle every 2 s)
  cpm@8=45                    tempo change: jump to 45 cpm at cycle 8 (fractions ok)
  cpm@2..16=90                tempo ramp: glide from the tempo at cycle 2 to 90 cpm at cycle 16, then hold
  name[sound]: pattern ; gain=.6 fast=2 slow=1 oct=-1
  // comments
sounds: ${SOUNDS.join(' ')}. "drums" atoms are ${DRUMS.join(' ')}. Other sounds take notes: c3 eb4 f#2 or MIDI numbers (c3 = 48; a bare letter is octave 3).

MINI-NOTATION (one pattern = one cycle, split evenly):
  a b c d        four steps          ~        rest
  [a b]          sub-group (two steps in one slot)
  a*3 / a/2      3x faster / 2x slower (integers; /2 spans two cycles)
  <a b c>        one per cycle, alternating     a!3  repeat   a@3  weight   a _  hold
  [a,b,c]        play together (chords, layered rhythms)
  a(3,8) a(3,8,2)  euclidean rhythm (hits, steps, rotation)     a?  drop ~half, deterministically

EXAMPLE:
  cpm=32
  drums[drums]: bd*2 [~ sn] bd [sn cp]
  hats[drums]: hh*8 ; gain=.5
  bass[saw]: <c2 c2 eb2 g1>*2 ; gain=.6
  lead[pluck]: c4 [e4 g4] <b3 d4>(3,8)

Tools: visualize (text piano roll + stats + a link a human can open to hear and watch it), render_audio (a WAV you can listen to), guide (this text).
Iterate: write, visualize, render_audio, listen, revise.`;

const CODE = { type: 'string', description: `strudelish program (max ${MAX_CODE} chars, ${MAX_TRACKS} tracks). See the guide tool.` };

const TOOLS = [
  { name: 'guide', description: 'Syntax reference and an example program for the strudelish pattern language.', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'visualize',
    description: 'Parse a program and return a text piano roll (one row per drum/pitch, columns are time), per-track stats, any errors, and a link that opens the same program in the browser visualizer with sound.',
    inputSchema: { type: 'object', properties: { code: CODE, cycles: { type: 'integer', minimum: 1, maximum: MAX_LOOP, description: 'Cycles to draw. Default: one full repeat of the pattern, up to 4.' } }, required: ['code'] },
  },
  {
    name: 'render_audio',
    description: `Synthesize the program to a mono 16-bit WAV (audio content) so an audio-capable model can listen to it. Also returns the piano roll. Max ${MAX_AUDIO_SECONDS} seconds.`,
    inputSchema: { type: 'object', properties: { code: CODE, cycles: { type: 'integer', minimum: 1, maximum: MAX_LOOP, description: `Cycles to render. Default: one full repeat of the pattern, as many as fit in ${MAX_AUDIO_SECONDS} s.` } }, required: ['code'] },
  },
];

const b64url = (s: string) => base64(new TextEncoder().encode(s)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const link = (code: string) => `${ORIGIN}/#c=${b64url(code)}`;

function load(a: any) {
  const prog = parseProgram(String(a?.code ?? ''));
  if (prog.errors.length) throw new Error('could not parse:\n' + prog.errors.join('\n') + '\n\n(call guide for the syntax)');
  return prog;
}

function summary(prog: any, cycles: number) {
  const evs = events(prog, 0, cycles);
  const lines = [`tempo: ${describeTempo(prog)} · ${cycleToSec(prog, cycles).toFixed(1)} s for ${cycles} cycle${cycles === 1 ? '' : 's'} · repeats every ${prog.loop} cycle${prog.loop === 1 ? '' : 's'} · ${evs.length} events in ${cycles} cycle${cycles === 1 ? '' : 's'}`];
  prog.tracks.forEach((t: any, i: number) => {
    const mine = evs.filter((e: any) => e.track === i);
    let extra = '';
    if (t.sound !== 'drums' && mine.length) {
      const ms = mine.map((e: any) => e.midi);
      extra = ` · range ${midiName(Math.min(...ms))}..${midiName(Math.max(...ms))}`;
    }
    lines.push(`${t.name}[${t.sound}] ${mine.length} events${extra}`);
  });
  return lines.concat(prog.warnings).join('\n');
}

async function tool(name: string, a: any) {
  switch (name) {
    case 'guide':
      return [{ type: 'text', text: GUIDE }];
    case 'visualize': {
      const prog = load(a);
      const cycles = Math.min(MAX_LOOP, a?.cycles ?? Math.min(4, prog.loop));
      const r = roll(prog, cycles);
      return [{ type: 'text', text: `${summary(prog, cycles)}\n\n${r.text}\n\n(${r.res} columns per cycle; X drum hit, # note onset, = held, . silence)\nOpen and hear it: ${link(String(a.code))}` }];
    }
    case 'render_audio': {
      const prog = load(a);
      const fit = cyclesWithin(prog, MAX_AUDIO_SECONDS, MAX_LOOP);
      const cycles = Math.min(MAX_LOOP, fit, a?.cycles ?? prog.loop);
      const r = roll(prog, Math.min(cycles, 4));
      const wav = wavBytes(renderAudio(prog, cycles, SR), SR);
      return [
        { type: 'text', text: `${summary(prog, cycles)}\nrendered ${cycles} cycle${cycles === 1 ? '' : 's'} = ${cycleToSec(prog, cycles).toFixed(1)} s, 16 kHz mono WAV.\n\n${r.text}\n\nOpen and hear it: ${link(String(a.code))}` },
        { type: 'audio', data: base64(wav), mimeType: 'audio/wav' },
      ];
    }
  }
  throw new Error(`unknown tool "${name}"`);
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type, mcp-session-id, mcp-protocol-version, accept',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS } });

async function rpc(msg: any) {
  const { id, method, params } = msg ?? {};
  if (id === undefined) return null; // notification
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id, result });
  const err = (code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });
  switch (method) {
    case 'initialize':
      return ok({
        protocolVersion: params?.protocolVersion ?? '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'strudelish', version: '1.0.0' },
        instructions: GUIDE,
      });
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: TOOLS });
    case 'tools/call':
      try {
        return ok({ content: await tool(params?.name, params?.arguments ?? {}) });
      } catch (e: any) {
        return ok({ isError: true, content: [{ type: 'text', text: String(e?.message ?? e) }] });
      }
  }
  return err(-32601, `method not found: ${method}`);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/mcp') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method !== 'POST') return json({ error: 'POST JSON-RPC here (streamable HTTP MCP)' }, 405);
      let body: any;
      try { body = await request.json(); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }, 400); }
      if (Array.isArray(body)) {
        const outs = (await Promise.all(body.map(rpc))).filter(Boolean);
        return outs.length ? json(outs) : new Response(null, { status: 202, headers: CORS });
      }
      const out = await rpc(body);
      return out ? json(out) : new Response(null, { status: 202, headers: CORS });
    }
    return env.ASSETS.fetch(request);
  },
};
