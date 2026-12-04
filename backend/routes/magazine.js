const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const MagazineSchema = require('../models/Magazine');

function getMagazineModel(req) {
  const storageDB = req.app.get('storageDB');
  if (storageDB.models.Magazine) return storageDB.models.Magazine;
  return storageDB.model('Magazine', MagazineSchema, 'magazines');
}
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
function normalizeUrl(url) {
  try { const u = new URL(url); return (u.origin + u.pathname).toLowerCase(); }
  catch { return String(url).split('?')[0].toLowerCase(); }
}
function getMedia(db) {
  let images = []; let pdfUrl = "", videoUrl = "", thumbnailUrl = "";
  let source = [];
  if (Array.isArray(db?.attachment) && db.attachment.length > 0) source = db.attachment;
  else if (Array.isArray(db?.originalattachment) && db.originalattachment.length > 0) source = db.originalattachment;
  else if (Array.isArray(db?.thumbnail) && db.thumbnail.length > 0) source = db.thumbnail;
  let seen = new Set();
  source.forEach(item => {
    const url = getUrl(item); if (!url) return;
    const key = normalizeUrl(url); if (seen.has(key)) return; seen.add(key);
    const l = url.toLowerCase();
    if (l.includes('.pdf')) { if (!pdfUrl) pdfUrl = url; }
    else if (l.match(/\.(mp4|mov|webm)/)) { if (!videoUrl) videoUrl = url; }
    else images.push(url);
  });
  if (Array.isArray(db?.thumbnail) && db.thumbnail[0]) thumbnailUrl = getUrl(db.thumbnail[0]);
  return { pdfUrl, imageUrl: images[0] || "", videoUrl, thumbnailUrl, images };
}
function cleanText(v) {
  if (typeof v === 'string') return v.replace(/<[^>]*>/g, '').trim();
  if (v == null) return "";
  if (typeof v === 'object') return cleanText(v.text || v.value || v.description || v.title || "");
  return String(v);
}
async function fetchOnePost(req, rawInput) {
  const sourceDB = req.app.get('sourceDB');
  const id = extractId(rawInput);
  let db = null;
  try {
    const PostModel = sourceDB.models.Post || sourceDB.model('Post', new mongoose.Schema({}, { collection: 'posts', strict: false }), 'posts');
    try { db = await PostModel.findById(id).lean(); } catch {}
    if (!db) try { db = await PostModel.findOne({ _id: id }).lean(); } catch {}
  } catch {}
  if (!db) return null;
  const m = getMedia(db);
  return {
    id: id,
    title: cleanText(db?.ogtitle || db?.title || "sample"),
    description: cleanText(db?.ogdescription || db?.description || "sample"),
    categoryname: cleanText(db?.categoryname || "others"),
    shareurl: cleanText(db?.shareurl || `https://www.ippomani.com/feed-detail/${id}`),
    author: cleanText(db?.createdbydomain || "ippomani.com"),
    image: m.imageUrl, images: m.images, thumbnailUrl: m.thumbnailUrl
  };
}
router.post('/magazine/fetch', async (req, res) => {
  try {
    const { urls = [], highlightUrls = [] } = req.body;
    if (!Array.isArray(urls) || urls.length < 3 || urls.length > 10) return res.status(400).json({ success: false, message: 'Post IDs or URLs - Min 3 to Max 10 required' });
    if (!Array.isArray(highlightUrls) || highlightUrls.length !== 3) return res.status(400).json({ success: false, message: 'Highlight 3 IDs or URLs required - Exactly 3' });
    const posts = [];
    for (const u of urls) { const p = await fetchOnePost(req, u); if (p) posts.push(p); }
    const highlights = [];
    for (const u of highlightUrls) { const p = await fetchOnePost(req, u); if (p) highlights.push(p); }
    if (posts.length < 3) return res.status(404).json({ success: false, message: 'Could not fetch at least 3 posts. Check IDs.' });
    if (highlights.length !== 3) return res.status(404).json({ success: false, message: 'Could not fetch all 3 highlight posts. Check IDs.' });
    res.json({ success: true, posts, highlights });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
router.post('/magazine/save', async (req, res) => {
  try {
    const { magazineTitle, urls, highlightUrls, creatorDetails, posts, highlights } = req.body;
    const Magazine = getMagazineModel(req);
    const doc = await Magazine.create({ magazineTitle, urls, highlightUrls, creatorDetails, posts, highlights, totalPages: 1 + (posts?.length || 0) + 1 });
    res.json({ success: true, id: doc._id });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
module.exports = router;