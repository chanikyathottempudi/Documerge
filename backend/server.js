require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const app = express();
app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '20mb' }));

const PORT = process.env.PORT || 5000;

// Source DB - Read posts from here
const sourceConn = mongoose.createConnection(process.env.SOURCE_MONGO_URI);
sourceConn.on('connected', () => console.log("SOURCE DB OK"));
sourceConn.on('error', (e) => console.log("SOURCE DB Error:", e.message));

// Storage DB - Save merged data here
const storageConn = mongoose.createConnection(process.env.STORAGE_MONGO_URI);
storageConn.on('connected', () => console.log("STORAGE DB OK"));
storageConn.on('error', (e) => console.log("STORAGE DB Error:", e.message));

// Magazine needs these names - same DBs, just new names
app.set('sourceDB', sourceConn);
app.set('storageDB', storageConn);

const Post = sourceConn.model('Post', new mongoose.Schema({}, { collection: 'posts', strict: false }));

function extractId(s) {
  s = String(s || "").trim();
  try { s = decodeURIComponent(s); } catch {}
  try { s = decodeURIComponent(s); } catch {}
  const m1 = s.match(/feed-detail\/([a-f0-9]{20,24})/i);
  if (m1) return m1[1];
  const m2 = s.match(/([a-f0-9]{24})/);
  if (m2) return m2[1];
  return s.split('/').pop().split('?')[0].trim();
}
function getUrl(a) { return typeof a === 'string' ? a : a?.url || a?.src || ""; }

// Remove query params and normalize - same image with different ?v=1 is same image
function normalizeUrl(url) {
  try {
    const u = new URL(url);
    return (u.origin + u.pathname).toLowerCase();
  } catch { return String(url).split('?')[0].toLowerCase(); }
}

// Take images from ONE source only, remove duplicates
function getMedia(db) {
  let images = [];
  let pdfUrl = "", videoUrl = "", thumbnailUrl = "";

  // Priority: attachment first, if empty then originalattachment, if empty then thumbnail
  // Do NOT merge all three - same image repeats in all three
  let source = [];
  if (Array.isArray(db?.attachment) && db.attachment.length > 0) source = db.attachment;
  else if (Array.isArray(db?.originalattachment) && db.originalattachment.length > 0) source = db.originalattachment;
  else if (Array.isArray(db?.thumbnail) && db.thumbnail.length > 0) source = db.thumbnail;

  let seen = new Set();
  source.forEach(item => {
    const url = getUrl(item);
    if (!url) return;
    const key = normalizeUrl(url);
    if (seen.has(key)) return; // Skip duplicate
    seen.add(key);
    const l = url.toLowerCase();
    if (l.includes('.pdf')) { if (!pdfUrl) pdfUrl = url; }
    else if (l.match(/\.(mp4|mov|webm)/)) { if (!videoUrl) videoUrl = url; }
    else images.push(url);
  });

  if (Array.isArray(db?.thumbnail) && db.thumbnail[0]) {
    thumbnailUrl = getUrl(db.thumbnail[0]);
  }

  let imageUrl = images[0] || "";
  return { pdfUrl, imageUrl, videoUrl, thumbnailUrl, images };
}

app.get('/api/pdf-proxy', async (req, res) => {
  try {
    const url = req.query.url;
    const r = await fetch(url);
    const buf = Buffer.from(await r.arrayBuffer());
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/octet-stream');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(buf);
  } catch (e) { res.status(500).send(e.message); }
});

// Support both ID and full URL
async function handlePost(rawInput, res) {
  const id = extractId(rawInput);
  let db = null; try { db = await Post.findById(id).lean(); } catch { }
  if (!db) try { db = await Post.findOne({ _id: id }).lean(); } catch { }
  if (!db) return res.status(404).json({ error: "Not found", triedId: id, received: String(rawInput) });
  const m = getMedia(db);
  res.setHeader('Cache-Control', 'no-cache');
  res.json({
    success: true, data: {
      _id: id, id: id,
      title: db?.ogtitle || db?.title || "sample",
      description: db?.ogdescription || db?.description || "sample",
      categoryname: db?.categoryname || "others",
      shareurl: db?.shareurl || `https://www.ippomani.com/feed-detail/${id}`,
      author: db?.createdbydomain || "ippomani.com",
      ...m
    }
  });
}

// Query param: /api/post?url=... or /api/post?id=...
app.get('/api/post', async (req, res) => {
  const raw = req.query.url || req.query.id || "";
  return handlePost(raw, res);
});

// Full URL: /api/post/https://...
app.get('/api/post/*', async (req, res) => {
  const raw = req.params[0] || "";
  return handlePost(raw, res);
});

// Only ID: /api/post/6b0c40d04aaa...
app.get('/api/post/:id', async (req, res) => {
  return handlePost(req.params.id, res);
});

// Magazine Routes - Does not disturb Poster
const magazineRoutes = require('./routes/magazine');
app.use('/api', magazineRoutes);

app.listen(PORT, () => console.log(`Backend READY on port ${PORT}`));