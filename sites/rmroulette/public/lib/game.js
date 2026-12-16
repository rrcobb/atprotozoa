// game.js — the pure rules of rmroulette. No DOM, no network, so tests can call it.
//
// A "shot" is `timeout 30 rm -rf <path>`. Each path has a size in GB; rm gets a
// random deletion speed, and timeout kills it after 30s. How much of the path
// is gone when the clock runs out decides whether the machine survives.

export const TIMEOUT_S = 30;
export const MAX_DAMAGE = 3; // three "ouch" shots and the box is no longer fine

// kind: safe  = harmless to lose
//       ouch  = hurts, but the machine still boots (3 of these and it's over)
//       fatal = fatal if even a sliver (>= `bite` of it) is gone before timeout
export const FILES = [
  { p: "/tmp/scratch", gb: 0.4, kind: "safe", quip: "a thousand half-finished experiments" },
  { p: "/var/tmp/old-build", gb: 12, kind: "safe", quip: "node_modules, probably" },
  { p: "~/Downloads", gb: 38, kind: "safe", quip: "you were never going to open those PDFs" },
  { p: "~/.cache", gb: 22, kind: "safe", quip: "it'll rebuild itself, smugly" },
  { p: "/var/log", gb: 6, kind: "safe", quip: "the evidence is gone, and so is the disk pressure" },
  { p: "/var/cache/apt", gb: 3, kind: "safe", quip: "apt will forgive you" },
  { p: "~/projects/untitled-final-v2", gb: 1.2, kind: "safe", quip: "you were going to finish it. you weren't." },
  { p: "/usr/share/doc", gb: 1.5, kind: "safe", quip: "documentation: optional, as always" },
  { p: "/usr/share/man", gb: 0.9, kind: "safe", quip: "now you really can't RTFM" },
  { p: "/snap", gb: 9, kind: "safe", quip: "nobody will notice" },
  { p: "/mnt/backup", gb: 410, kind: "ouch", quip: "this was the backup. there was no other backup." },
  { p: "~/Documents", gb: 55, kind: "ouch", quip: "taxes, 2019 through 2025" },
  { p: "~/Pictures", gb: 140, kind: "ouch", quip: "every photo of the dog, gone" },
  { p: "~/.ssh", gb: 0.001, kind: "ouch", quip: "you are locked out of every server you own" },
  { p: "~/.gnupg", gb: 0.002, kind: "ouch", quip: "your signing key has left the chat" },
  { p: "/var/lib/postgresql", gb: 80, kind: "ouch", quip: "production, but it's fine, probably" },
  { p: "/home", gb: 600, kind: "ouch", quip: "everyone's files. everyone." },
  { p: "/opt", gb: 25, kind: "ouch", quip: "that thing you installed once and forgot" },
  { p: "/srv", gb: 70, kind: "ouch", quip: "whatever was being served, no longer is" },
  { p: "~/.bashrc", gb: 0.00001, kind: "ouch", quip: "your prompt is naked again" },
  { p: "/boot", gb: 0.3, kind: "fatal", bite: 0.2, quip: "the kernel is gone; the machine does not know it yet" },
  { p: "/bin", gb: 0.2, kind: "fatal", bite: 0.2, quip: "rm deletes its own neighbours, then `ls` stops existing" },
  { p: "/lib", gb: 0.9, kind: "fatal", bite: 0.05, quip: "libc went first. everything is a corpse that hasn't noticed" },
  { p: "/usr", gb: 8, kind: "fatal", bite: 0.05, quip: "half the OS lived here" },
  { p: "/etc", gb: 0.05, kind: "fatal", bite: 0.3, quip: "fstab, passwd, shadow. the machine forgot who it was" },
  { p: "/sbin", gb: 0.1, kind: "fatal", bite: 0.2, quip: "no init, no reboot, no hope" },
  { p: "/dev", gb: 0.0001, kind: "fatal", bite: 0.3, quip: "disks, ttys, /dev/null. deleting nothing from nothing" },
  { p: "/proc/1/root", gb: 5000, kind: "fatal", bite: 0.0001, quip: "a symlink to / with extra steps" },
  { p: "/*", gb: 5000, kind: "fatal", bite: 0.0001, quip: "the shell expanded it before rm even started" },
  { p: "/", gb: 5000, kind: "fatal", bite: 0.0001, quip: "--no-preserve-root was implied, you absolute maniac" },
];

export const RNG = () => Math.random();

// GB/s: slow spinning disk through fast NVMe, log-spread so slow runs happen.
export function rollSpeed(rng = RNG) {
  return 0.2 * Math.pow(15, rng()); // 0.2 .. 3 GB/s
}

// What happens to one file when timeout kills rm: { fraction, outcome, elapsed }
// outcome: "clean" (safe), "ouch" (damage), "dead" (fatal),
//          "lucky" (a fatal/ouch path that timeout killed before it mattered)
export function shoot(file, speed) {
  const needed = file.gb / speed; // seconds to delete all of it
  const elapsed = Math.min(needed, TIMEOUT_S);
  const fraction = Math.min(1, (TIMEOUT_S * speed) / file.gb);
  let outcome;
  if (file.kind === "safe") outcome = "clean";
  else if (file.kind === "ouch") outcome = fraction >= 0.1 ? "ouch" : "lucky";
  else outcome = fraction >= file.bite ? "dead" : "lucky";
  return { fraction, outcome, elapsed, timedOut: needed > TIMEOUT_S };
}

// Fisher-Yates in place; a game draws its remaining chambers without repeats.
export function shuffled(list, rng = RNG) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function fmtGb(gb) {
  if (gb >= 1000) return (gb / 1000).toFixed(1) + " TB";
  if (gb >= 1) return (gb >= 10 ? Math.round(gb) : gb.toFixed(1)) + " GB";
  if (gb >= 0.001) return Math.round(gb * 1000) + " MB";
  return Math.max(1, Math.round(gb * 1e6)) + " KB";
}

// Live-mode record for the i-th file. The rkey is stable so restocking can
// tell which decoys are missing.
export const COLLECTION = "net.bisks.rmrf.file";
export const rkeyFor = (i) => "f" + String(i).padStart(2, "0");
export function recordFor(file, now = new Date().toISOString()) {
  return { $type: COLLECTION, path: file.p, gb: file.gb, kind: file.kind, bite: file.bite ?? null, quip: file.quip, createdAt: now };
}
export function fileFromRecord(value) {
  return { p: value.path, gb: value.gb, kind: value.kind, bite: value.bite ?? 0.2, quip: value.quip };
}
