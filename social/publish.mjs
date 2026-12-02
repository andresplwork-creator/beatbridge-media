// BeatBridge social publisher. Runs on a schedule in GitHub Actions and publishes the posts in
// social/schedule.json that are due. Needs Node 20+. No dependencies.
import fs from 'node:fs';

const RAW = 'https://raw.githubusercontent.com/andresplwork-creator/beatbridge-media/main/';
const IG = 'https://graph.instagram.com/v25.0';
const GRACE_MS = 6 * 3600 * 1000; // a post more than 6 h late is skipped, never published in a burst
const DRY = process.env.DRY_RUN === 'true';
const { IG_USER_ID, IG_ACCESS_TOKEN } = process.env;

const schedule = JSON.parse(fs.readFileSync('social/schedule.json', 'utf8'));
const posted = JSON.parse(fs.readFileSync('social/posted.json', 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ig(path, params, method = 'POST') {
  const body = new URLSearchParams({ ...params, access_token: IG_ACCESS_TOKEN });
  const res = method === 'GET' ? await fetch(`${IG}/${path}?${body}`) : await fetch(`${IG}/${path}`, { method, body });
  const json = await res.json();
  if (!res.ok || json.error) throw new Error(`${path}: ${JSON.stringify(json.error || json).replace(IG_ACCESS_TOKEN, '***')}`);
  return json;
}
async function ready(id, tries = 30) {
  for (let i = 0; i < tries; i++) {
    const { status_code } = await ig(id, { fields: 'status_code' }, 'GET');
    if (status_code === 'FINISHED') return;
    if (status_code === 'ERROR' || status_code === 'EXPIRED') throw new Error(`container ${id} is ${status_code}`);
    await sleep(10000);
  }
  throw new Error(`container ${id} not ready in time`);
}
async function alreadyLive(caption) {
  const first = caption.split('\n')[0];
  const { data = [] } = await ig(`${IG_USER_ID}/media`, { fields: 'caption,timestamp', limit: '10' }, 'GET');
  return data.some((m) => (m.caption || '').startsWith(first) && Date.now() - Date.parse(m.timestamp) < 48 * 3600 * 1000);
}
async function publishInstagram(p) {
  if (await alreadyLive(p.caption)) return 'already-live';
  let creation;
  if (p.type === 'image') {
    creation = (await ig(`${IG_USER_ID}/media`, { image_url: RAW + p.media[0], caption: p.caption })).id;
  } else if (p.type === 'carousel') {
    const kids = [];
    for (const m of p.media) kids.push((await ig(`${IG_USER_ID}/media`, { image_url: RAW + m, is_carousel_item: 'true' })).id);
    for (const k of kids) await ready(k);
    creation = (await ig(`${IG_USER_ID}/media`, { media_type: 'CAROUSEL', children: kids.join(','), caption: p.caption })).id;
  } else if (p.type === 'reel') {
    const params = { media_type: 'REELS', video_url: RAW + p.media[0], caption: p.caption, share_to_feed: 'true' };
    if (p.cover) params.cover_url = RAW + p.cover;
    creation = (await ig(`${IG_USER_ID}/media`, params)).id;
  } else throw new Error(`unknown type ${p.type}`);
  await ready(creation);
  return (await ig(`${IG_USER_ID}/media_publish`, { creation_id: creation })).id;
}
const PUBLISHERS = { instagram: publishInstagram };

const now = Date.now();
let failed = 0;
for (const p of schedule.posts) {
  const at = Date.parse(p.at);
  if (posted[p.id] || !p.approved || now < at) continue;
  if (now - at > GRACE_MS) { posted[p.id] = { status: 'missed', at: new Date().toISOString() }; console.log(`MISSED ${p.id}`); continue; }
  const fn = PUBLISHERS[p.platform];
  if (!fn) { console.log(`SKIP ${p.id}: no publisher for ${p.platform}`); continue; }
  if (p.platform === 'instagram' && !(IG_USER_ID && IG_ACCESS_TOKEN)) { console.log(`WAITING ${p.id}: Instagram secrets not set`); continue; }
  if (DRY) { console.log(`DRY ${p.id} (${p.type}, ${p.media.length} file/s)`); continue; }
  try {
    const id = await fn(p);
    posted[p.id] = { status: 'published', at: new Date().toISOString(), id };
    console.log(`PUBLISHED ${p.id} -> ${id}`);
  } catch (e) { failed++; console.error(`FAILED ${p.id}: ${e.message}`); }
  fs.writeFileSync('social/posted.json', JSON.stringify(posted, null, 2) + '\n');
}
fs.writeFileSync('social/posted.json', JSON.stringify(posted, null, 2) + '\n');
if (DRY && IG_USER_ID && IG_ACCESS_TOKEN) {
  const me = await ig('me', { fields: 'user_id,username' }, 'GET');
  console.log(`Instagram token OK for @${me.username}`);
}
process.exit(failed ? 1 : 0);
