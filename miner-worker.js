/* NerdMiner-C3 web madencisi – Web Worker.
 * Midstate (header'ın ilk 64 baytı) iş başına bir kez hesaplanır; her nonce için
 * yalnızca 2 SHA-256 sıkıştırması yapılır (ESP32 firmware'indeki job_prepare/mine_chunk ile aynı).
 */
importScripts("miner-core.js");

const C = self.MinerCore;
const K = C.SHA256_K;
const IV = C.SHA256_IV;
const CHUNK = 2048;

const W = new Int32Array(64);   // 2. blok mesaj kelimeleri (ilk 16 kelime)
const W2 = new Int32Array(64);  // 2. SHA-256 bloğu
const h1 = new Int32Array(8);
const h2 = new Int32Array(8);

let running = false;
let looping = false;
let job = null;
let pendingHashes = 0;
let ticks = 0;

self.onmessage = function (ev) {
  const m = ev.data;
  if (!m || !m.type) return;
  if (m.type === "stop") {
    running = false;
    job = null;
  } else if (m.type === "start" || m.type === "job") {
    running = true;
    setJob(m.job);
    schedule();
  } else if (m.type === "target" && job) {
    // Havuz zorluğu yeni iş gelmeden değişebilir (mining.set_difficulty)
    const shareTarget = new Uint8Array(m.shareTarget);
    job.shareTarget = shareTarget;
    job.shareTop = ((shareTarget[0] << 24) | (shareTarget[1] << 16) | (shareTarget[2] << 8) | shareTarget[3]) >>> 0;
  }
};

function setJob(j) {
  const prefix = new Uint8Array(j.prefix);
  const mid = C.computeMidstate(prefix);
  const blockTarget = new Uint8Array(j.blockTarget);
  const shareTarget = new Uint8Array(j.shareTarget);

  // 2. blok: header[64..79] (merkle[28..31], ntime, nbits, nonce) + padding
  W[0] = ((prefix[64] << 24) | (prefix[65] << 16) | (prefix[66] << 8) | prefix[67]) | 0;
  W[1] = ((prefix[68] << 24) | (prefix[69] << 16) | (prefix[70] << 8) | prefix[71]) | 0;
  W[2] = ((prefix[72] << 24) | (prefix[73] << 16) | (prefix[74] << 8) | prefix[75]) | 0;
  W[4] = 0x80000000 | 0;
  for (let i = 5; i < 15; i++) W[i] = 0;
  W[15] = 640; // 80 bayt = 640 bit

  // 2. SHA-256 bloğu: 32 baytlık hash + padding (256 bit)
  W2[8] = 0x80000000 | 0;
  for (let i = 9; i < 15; i++) W2[i] = 0;
  W2[15] = 256;

  job = {
    seq: j.seq,
    jobId: j.jobId,
    en2: j.en2,
    ntimeHex: j.ntimeHex,
    prefix: prefix,
    mid: mid,
    blockTarget: blockTarget,
    shareTarget: shareTarget,
    blockTop: ((blockTarget[0] << 24) | (blockTarget[1] << 16) | (blockTarget[2] << 8) | blockTarget[3]) >>> 0,
    shareTop: ((shareTarget[0] << 24) | (shareTarget[1] << 16) | (shareTarget[2] << 8) | shareTarget[3]) >>> 0,
    nonce: (Math.random() * 4294967296) >>> 0,
    bestTop: 0xffffffff,
    bestDiff: 0
  };
}

// setTimeout(0) tarayıcılarda iç içe çağrılarda 4 ms'ye kadar kısıtlanır;
// bu da madencilik döngüsünün çoğu zamanını boşta bırakır. MessageChannel
// ile mikro gecikme olmadan sıradaki dilime geçilir.
const hasChannel = typeof MessageChannel !== "undefined";
const schedChannel = hasChannel ? new MessageChannel() : null;
if (schedChannel) schedChannel.port1.onmessage = tick;

function schedule() {
  if (looping) return;
  looping = true;
  if (schedChannel) schedChannel.port2.postMessage(null);
  else setTimeout(tick, 0);
}

function tick() {
  if (!running || !job) {
    looping = false;
    return;
  }
  mineChunk(CHUNK);
  ticks++;
  if ((ticks & 31) === 0) {
    self.postMessage({ type: "hashes", count: pendingHashes });
    pendingHashes = 0;
  }
  if (running && job) {
    if (schedChannel) schedChannel.port2.postMessage(null);
    else setTimeout(tick, 0);
  } else {
    looping = false;
  }
}

function mineChunk(count) {
  const j = job;
  const mid = j.mid;
  const blockTarget = j.blockTarget;
  const shareTarget = j.shareTarget;
  const blockTop = j.blockTop;
  const shareTop = j.shareTop;
  let nonce = j.nonce;

  for (let i = 0; i < count; i++) {
    const n = nonce;
    nonce = (nonce + 1) >>> 0;

    // nonce header'da little-endian; SHA-256 mesaj kelimesi big-endian
    W[3] = ((n & 0xff) << 24) | (((n >>> 8) & 0xff) << 16) | (((n >>> 16) & 0xff) << 8) | ((n >>> 24) & 0xff);

    h1[0] = mid[0]; h1[1] = mid[1]; h1[2] = mid[2]; h1[3] = mid[3];
    h1[4] = mid[4]; h1[5] = mid[5]; h1[6] = mid[6]; h1[7] = mid[7];
    C.compress(h1, W);

    W2[0] = h1[0]; W2[1] = h1[1]; W2[2] = h1[2]; W2[3] = h1[3];
    W2[4] = h1[4]; W2[5] = h1[5]; W2[6] = h1[6]; W2[7] = h1[7];
    h2[0] = IV[0]; h2[1] = IV[1]; h2[2] = IV[2]; h2[3] = IV[3];
    h2[4] = IV[4]; h2[5] = IV[5]; h2[6] = IV[6]; h2[7] = IV[7];
    C.compress(h2, W2);

    const w7 = h2[7];
    const top = (((w7 & 0xff) << 24) | (((w7 >>> 8) & 0xff) << 16) | (((w7 >>> 16) & 0xff) << 8) | ((w7 >>> 24) & 0xff)) >>> 0;
    if (top < j.bestTop) {
      const d = C.hashWordsDifficulty(h2);
      if (d > j.bestDiff) {
        j.bestDiff = d;
        j.bestTop = top;
        self.postMessage({ type: "best", diff: d });
      }
    }

    if (top <= blockTop && C.hashWordsLeCmp(h2, blockTarget) <= 0) {
      self.postMessage({
        type: "share", seq: j.seq, jobId: j.jobId, en2: j.en2,
        ntimeHex: j.ntimeHex, nonce: n, diff: C.hashWordsDifficulty(h2), block: true
      });
    } else if (top <= shareTop && C.hashWordsLeCmp(h2, shareTarget) <= 0) {
      self.postMessage({
        type: "share", seq: j.seq, jobId: j.jobId, en2: j.en2,
        ntimeHex: j.ntimeHex, nonce: n, diff: C.hashWordsDifficulty(h2), block: false
      });
    }
  }
  j.nonce = nonce;
  pendingHashes += count;
}
