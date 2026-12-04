// App.jsx - FULL CODE
// Tab 1: Poster Generator - Existing code kept same
// Tab 2: Create Magazine - Uses /magazine.html iframe, same as poster.html pattern
// Install: npm install jspdf

import { useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { jsPDF } from "jspdf";

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js`;

// Auto API Base - localhost in dev, same host in production
const API_BASE = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
  ? "http://localhost:5000"
  : `http://${window.location.hostname}:5000`;

const getText = (v) => {
  if (typeof v === "string") return v;
  if (v == null) return "";
  if (typeof v === "object") {
    if (v.text) return String(v.text);
    if (v.value) return String(v.value);
    if (v.description) return String(v.description);
    if (v.title) return String(v.title);
    return JSON.stringify(v);
  }
  return String(v);
};

const hasValidImage = (url) => typeof url === "string" && url.trim().length > 10;

// Extract website name from shareurl. Removes www, path, query.
const getSiteName = (shareurl, fallback) => {
  const raw = String(shareurl || fallback || "").trim();
  if (!raw) return "ippomani.com";
  try {
    const withProtocol = raw.startsWith("http") ? raw : `https://${raw}`;
    const host = new URL(withProtocol).hostname.toLowerCase();
    return host.replace(/^www\./, "");
  } catch {
    const cleaned = raw.replace(/^https?:\/\//i, "").replace(/^www\./i, "");
    const host = cleaned.split("/")[0].split("?")[0].split(":")[0];
    return host || "ippomani.com";
  }
};

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
    setTimeout(() => resolve(img.complete && img.naturalWidth > 0 ? img : null), 8000);
  });
}

function coverCrop(img, targetW, targetH) {
  const srcRatio = img.naturalWidth / img.naturalHeight;
  const targetRatio = targetW / targetH;
  let sw, sh, sx, sy;
  if (srcRatio > targetRatio) {
    sh = img.naturalHeight;
    sw = sh * targetRatio;
    sx = (img.naturalWidth - sw) / 2;
    sy = 0;
  } else {
    sw = img.naturalWidth;
    sh = sw / targetRatio;
    sx = 0;
    sy = (img.naturalHeight - sh) / 2;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(img.naturalWidth, 1200);
  canvas.height = Math.round(canvas.width / targetRatio);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function getQRDataUrl(text) {
  try {
    const url = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=5&data=${encodeURIComponent(text)}`;
    const res = await fetch(url);
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.readAsDataURL(blob);
    });
  } catch { return null; }
}

export default function App() {
  const [activeTab, setActiveTab] = useState('poster');
  const [input, setInput] = useState("");
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [magazineTitle, setMagazineTitle] = useState('');
  const [creatorDetails, setCreatorDetails] = useState('');
  const [urlsText, setUrlsText] = useState('');
  const [highlightText, setHighlightText] = useState('');
  const [magLoading, setMagLoading] = useState(false);
  const [magMessage, setMagMessage] = useState('');

  const pdfToImage = async (pdfUrl) => {
    let buffer;
    try {
      const response = await fetch(pdfUrl);
      buffer = await response.arrayBuffer();
    } catch {
      const response = await fetch(`${API_BASE}/api/pdf-proxy?url=${encodeURIComponent(pdfUrl)}`);
      buffer = await response.arrayBuffer();
    }
    const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 3 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport }).promise;
    const cropTop = Math.floor(canvas.height * 0.07);
    const cropLeft = Math.floor(canvas.width * 0.02);
    const cropRight = Math.floor(canvas.width * 0.02);
    const cropBottom = Math.floor(canvas.height * 0.02);
    const cropped = document.createElement("canvas");
    cropped.width = canvas.width - cropLeft - cropRight;
    cropped.height = canvas.height - cropTop - cropBottom;
    const cCtx = cropped.getContext("2d");
    cCtx.fillStyle = "#ffffff";
    cCtx.fillRect(0, 0, cropped.width, cropped.height);
    cCtx.drawImage(canvas, cropLeft, cropTop, cropped.width, cropped.height, 0, 0, cropped.width, cropped.height);
    return cropped.toDataURL("image/png", 1.0);
  };

  const urlToDataUrl = async (url) => {
    try {
      const proxyUrl = `${API_BASE}/api/pdf-proxy?url=${encodeURIComponent(url)}`;
      let response = await fetch(url).catch(() => null);
      if (!response || !response.ok) response = await fetch(proxyUrl);
      const blob = await response.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(blob);
      });
    } catch { return ""; }
  };

  const fetchAllPosts = async () => {
    const lines = input.split("\n").map((s) => s.trim()).filter((s) => s.length > 5);
    if (lines.length === 0) { alert("Please paste at least one URL"); return; }
    setLoading(true);
    setPosts([]);
    const allPosts = [];
    for (let i = 0; i < lines.length; i++) {
      try {
        const response = await fetch(`${API_BASE}/api/post?url=${encodeURIComponent(lines[i])}&t=${Date.now()}`);
        if (!response.ok) { console.log("Failed", lines[i], response.status); continue; }
        const json = await response.json();
        const data = json.data;
        if (!data) continue;
        let finalImages = [];
        if (data.images && data.images.length > 0) {
          let seen = new Set();
          let uniqueUrls = [];
          data.images.forEach((u) => {
            let key = String(u).split("?")[0].toLowerCase();
            if (!seen.has(key)) { seen.add(key); uniqueUrls.push(u); }
          });
          finalImages = await Promise.all(uniqueUrls.map((u) => urlToDataUrl(u)));
        } else if (data.thumbnailUrl) {
          finalImages = [await urlToDataUrl(data.thumbnailUrl)];
        } else if (data.pdfUrl) {
          finalImages = [await pdfToImage(data.pdfUrl)];
        } else if (data.imageUrl) {
          finalImages = [await urlToDataUrl(data.imageUrl)];
        }
        finalImages = finalImages.filter(hasValidImage);
        const shareurl = getText(data.shareurl);
        const siteName = getSiteName(shareurl, getText(data.author));
        allPosts.push({
          id: data._id,
          title: getText(data.title),
          description: getText(data.description),
          categoryname: getText(data.categoryname),
          shareurl,
          image: finalImages[0] || "",
          images: finalImages,
          domain: siteName,
          siteName: siteName,
        });
      } catch (e) { console.log("Failed", lines[i]); }
    }
    setPosts(allPosts);
    setLoading(false);
  };

  const downloadAsPdf = async () => {
    if (posts.length === 0) { alert("No data to download"); return; }
    if (loading) return;
    setLoading(true);
    try {
      const pdf = new jsPDF({ unit: "pt", format: "a4", orientation: "portrait", compress: true });
      for (let i = 0; i < posts.length; i++) {
        const p = posts[i];
        const imgs = (p.images || []).filter(hasValidImage);
        const title = String(p.title || "");
        const desc = String(p.description || "").replace(/<[^>]*>/g, "");
        const dateStr = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).toUpperCase();
        const siteName = getSiteName(p.shareurl, p.siteName || p.domain);
        if (i > 0) pdf.addPage("a4", "portrait");
        const LEFT = 50, WIDTH = 495;
        const hasImg = imgs.length > 0;
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(16);
        pdf.setTextColor(43, 87, 151);
        pdf.text(siteName, LEFT, 36);
        if (p.shareurl) {
          const qr = await getQRDataUrl(p.shareurl);
          if (qr) {
            pdf.addImage(qr, "PNG", 460, 10, 65, 65);
            pdf.setFont("helvetica", "normal");
            pdf.setFontSize(5);
            pdf.setTextColor(85, 85, 85);
            pdf.text("SCAN FOR FULL REPORT", 460, 82);
          }
        }
        pdf.setDrawColor(43, 87, 151);
        pdf.setLineWidth(1.5);
        pdf.line(LEFT, 92, 418, 92);
        pdf.setFont("times", "bold");
        pdf.setFontSize(hasImg ? 20 : 32);
        pdf.setTextColor(0, 0, 0);
        const titleLines = pdf.splitTextToSize(title, hasImg ? 400 : WIDTH);
        let y = 120;
        pdf.text(titleLines, LEFT, y);
        y += titleLines.length * (hasImg ? 24 : 36) + 8;
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(hasImg ? 7 : 11);
        pdf.setTextColor(102, 102, 102);
        pdf.text(`By ${siteName}   ${dateStr}`, LEFT, y);
        y += hasImg ? 22 : 30;
        if (imgs.length === 1) {
          const img = await loadImage(imgs[0]);
          if (img) {
            const cropped = coverCrop(img, 495, 320);
            pdf.addImage(cropped.toDataURL("image/jpeg", 1.0), "JPEG", LEFT, y, WIDTH, 320);
            y += 320 + 15;
          }
        } else if (imgs.length >= 2) {
          const boxW = 244, boxH = 190, gap = 7;
          const img1 = await loadImage(imgs[0]);
          const img2 = await loadImage(imgs[1]);
          if (img1) {
            const c1 = coverCrop(img1, boxW, boxH);
            pdf.addImage(c1.toDataURL("image/jpeg", 1.0), "JPEG", LEFT, y, boxW, boxH);
          }
          if (img2) {
            const c2 = coverCrop(img2, boxW, boxH);
            pdf.addImage(c2.toDataURL("image/jpeg", 1.0), "JPEG", LEFT + boxW + gap, y, boxW, boxH);
          }
          if (imgs.length >= 3) {
            const img3 = await loadImage(imgs[2]);
            const img4 = imgs.length >= 4 ? await loadImage(imgs[3]) : null;
            const y2 = y + boxH + 6;
            if (img3) {
              const c3 = coverCrop(img3, boxW, boxH);
              pdf.addImage(c3.toDataURL("image/jpeg", 1.0), "JPEG", LEFT, y2, boxW, boxH);
            }
            if (img4) {
              const c4 = coverCrop(img4, boxW, boxH);
              pdf.addImage(c4.toDataURL("image/jpeg", 1.0), "JPEG", LEFT + boxW + gap, y2, boxW, boxH);
            }
            y = y2 + boxH + 15;
          } else {
            y += boxH + 15;
          }
        } else {
          y += 12;
        }
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(hasImg ? 12 : 16);
        pdf.setTextColor(51, 51, 51);
        const descLines = pdf.splitTextToSize(desc, WIDTH);
        pdf.text(descLines, LEFT, y, { lineHeightFactor: 1.6 });
        y += descLines.length * (hasImg ? 19 : 26) + 20;
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(11);
        pdf.setTextColor(0, 0, 0);
        pdf.text("CATEGORY : ", LEFT, y);
        pdf.setFont("helvetica", "normal");
        pdf.text(String(p.categoryname || "others"), LEFT + 78, y);
        y += 20;
        pdf.setFont("helvetica", "bold");
        pdf.text("ID : ", LEFT, y);
        pdf.setFont("helvetica", "normal");
        pdf.text(String(p.id || ""), LEFT + 28, y);
        y += 20;
        pdf.setFont("helvetica", "bold");
        pdf.text("LINK : ", LEFT, y);
        pdf.setFont("helvetica", "bold");
        pdf.setTextColor(13, 71, 161);
        const linkLines = pdf.splitTextToSize(String(p.shareurl || ""), WIDTH - 42);
        pdf.text(linkLines, LEFT + 42, y);
      }
      pdf.save("poster.pdf");
    } catch (e) {
      alert("PDF failed, please try again");
    }
    setLoading(false);
  };

  const handleMagazineDownload = async () => {
    const parseUrls = (text) => text.split('\n').map(l => l.trim()).filter(Boolean);
    const urls = parseUrls(urlsText);
    const highlightUrls = parseUrls(highlightText);
    if (!magazineTitle.trim()) return setMagMessage('Error: Enter Magazine Title');
    if (urls.length < 3 || urls.length > 10) return setMagMessage('Error: Post IDs or URLs - Min 3 to Max 10 required');
    if (highlightUrls.length !== 3) return setMagMessage('Error: Highlight 3 IDs or URLs required - Exactly 3');
    setMagLoading(true);
    setMagMessage('Fetching posts and generating PDF... Please wait');
    try {
      const fetchRes = await fetch(`${API_BASE}/api/magazine/fetch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls, highlightUrls })
      });
      const fetchJson = await fetchRes.json();
      if (!fetchJson.success) throw new Error(fetchJson.message);
      fetch(`${API_BASE}/api/magazine/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ magazineTitle, urls, highlightUrls, creatorDetails, posts: fetchJson.posts, highlights: fetchJson.highlights })
      }).catch(() => {});
      const iframe = document.createElement('iframe');
      iframe.src = '/magazine.html';
      iframe.style.display = 'none';
      document.body.appendChild(iframe);
      const onMsg = (e) => {
        if (e.data?.type === 'MAGAZINE_READY') {
          iframe.contentWindow.postMessage({ type: 'GENERATE_MAGAZINE', magazineTitle, creatorDetails, posts: fetchJson.posts, highlights: fetchJson.highlights }, '*');
        }
        if (e.data?.type === 'MAGAZINE_DONE') {
          window.removeEventListener('message', onMsg);
          setTimeout(() => iframe.remove(), 1000);
          setMagMessage('PDF Downloaded Successfully!');
          setMagLoading(false);
        }
      };
      window.addEventListener('message', onMsg);
    } catch (err) {
      setMagMessage('Error: ' + (err.message || 'Failed'));
      setMagLoading(false);
    }
  };

  return (
    <div className="app-wrap">
      <style>{`
        *{box-sizing:border-box}
        .app-wrap{min-height:100vh;background:#f0f2f5;padding:16px}
        .app-card{max-width:800px;margin:0 auto;background:#fff;padding:20px;border-radius:12px}
        .app-title{margin:0;color:#0D47A1;font-size:22px}
        .app-label{font-size:12px;font-weight:700;margin-top:15px;display:block}
        .app-textarea{width:100%;padding:12px;border:1px solid #d1d5db;border-radius:8px;font-family:monospace;font-size:13px;height:130px;margin-top:6px}
        .btn-row{display:flex;gap:10px;margin-top:12px}
        .btn-fetch{flex:1;padding:12px;background:#0D47A1;color:#fff;border:none;border-radius:8px;font-weight:700;cursor:pointer}
        .btn-clear{padding:12px;background:#e5e7eb;border:none;border-radius:8px;font-weight:700;cursor:pointer}
        .preview-grid{display:grid;gap:15px}
        .preview-card{border:1px solid #e5e7eb;border-radius:10px;padding:12px;display:flex;gap:15px}
        .preview-images{width:150px;flex-shrink:0;display:flex;flex-direction:column;gap:6px}
        .preview-img{width:100%;height:auto;max-height:220px;object-fit:contain;border-radius:6px;border:1px solid #ddd;background:#fff;display:block}
        .preview-images.two{display:grid;grid-template-columns:1fr 1fr;gap:6px;width:150px}
        .preview-images.two .preview-img{height:150px;object-fit:cover}
        .no-image-box{width:150px;height:150px;border-radius:6px;border:1px dashed #cbd5e1;background:#f1f5f9;color:#64748b;font-size:13px;font-weight:700;display:flex;align-items:center;justify-content:center;text-align:center;flex-shrink:0}
        .preview-info{text-align:left;font-size:13px;word-break:break-word;min-width:0}
        .preview-info a{word-break:break-all}
        .btn-download{width:100%;margin-top:20px;padding:16px;border:none;border-radius:10px;font-weight:800;font-size:15px;cursor:pointer;color:#fff}
        .btn-download:disabled{opacity:0.7}
        .tabs{display:flex;gap:10px;max-width:800px;margin:0 auto 16px auto}
        .tab-btn{flex:1;padding:14px;background:#DCE6F2;border:none;border-radius:8px;cursor:pointer;font-weight:700;font-size:14px;color:#1A2A44}
        .tab-btn.active{background:#1A2A44;color:#fff}
        .field{margin-bottom:16px}
        .field label{font-weight:700;font-size:14px;display:block;margin-bottom:6px;color:#1A2A44}
        .field label span{font-weight:400;color:#64748B;font-size:12px}
        .input,.textarea{width:100%;padding:12px;border:1px solid #D5DDE8;border-radius:8px;font-family:inherit;font-size:14px;background:#fff;outline:none;color:#1A2A44}
        .textarea{resize:vertical;line-height:1.6}
        .btn-pdf{width:100%;padding:16px;background:#1A2A44;color:#fff;border:none;border-radius:10px;cursor:pointer;font-weight:800;font-size:16px}
        .btn-pdf:disabled{opacity:0.6}
        .message{text-align:center;margin-top:15px;font-weight:700}
        .message.error{color:#DC2626}
        .message.success{color:#16A34A}
        @media (max-width: 600px) {
          .app-wrap{padding:8px}
          .app-card{padding:14px;border-radius:10px}
          .app-title{font-size:19px;text-align:center}
          .app-textarea{font-size:14px;height:110px}
          .btn-row{flex-direction:column}
          .btn-fetch,.btn-clear{width:100%;padding:14px;font-size:15px}
          .preview-card{flex-direction:column;padding:10px}
          .preview-images{width:100%}
          .preview-images.two{width:100%}
          .preview-images.two .preview-img{height:160px}
          .preview-img{max-height:280px}
          .no-image-box{width:100%;height:120px}
          .preview-info{font-size:14px}
          .btn-download{padding:16px;font-size:16px;position:sticky;bottom:10px}
        }
      `}</style>
      <div className="tabs">
        <button onClick={() => setActiveTab('poster')} className={`tab-btn ${activeTab === 'poster' ? 'active' : ''}`}>Poster Generator</button>
        <button onClick={() => setActiveTab('magazine')} className={`tab-btn ${activeTab === 'magazine' ? 'active' : ''}`}>Create Magazine</button>
      </div>
      {activeTab === 'poster' ? (
        <div className="app-card">
          <h2 className="app-title">Poster Generator Form</h2>
          <label className="app-label">Paste URLs or Links</label>
          <textarea value={input} onChange={(e) => setInput(e.target.value)} className="app-textarea" placeholder="Example URL or ID: https://www.ippochennai.com/feed-detail/6afc11dd397b53b5b408b95f5-nature" />
          <div className="btn-row">
            <button onClick={fetchAllPosts} disabled={loading} className="btn-fetch">{loading ? "Loading..." : "Fetch"}</button>
            <button onClick={() => { setInput(""); setPosts([]); }} className="btn-clear">Clear</button>
          </div>
          {posts.length > 0 && (
            <div style={{ marginTop: "20px" }}>
              <h3>Preview - Form Data and Image</h3>
              <div className="preview-grid">
                {posts.map((post, index) => {
                  const imgs = (post.images || []).filter(hasValidImage);
                  return (
                    <div key={index} className="preview-card">
                      {imgs.length === 0 ? (
                        <div className="no-image-box">No Image</div>
                      ) : (
                        <div className={imgs.length >= 2 ? "preview-images two" : "preview-images"}>
                          {imgs.map((src, ii) => (<img key={ii} src={src} alt={`poster-${ii}`} className="preview-img" />))}
                        </div>
                      )}
                      <div className="preview-info">
                        <div><strong>Title:</strong> {post.title}</div>
                        <div style={{ marginTop: "5px" }}><strong>Category:</strong> {post.categoryname}</div>
                        <div style={{ marginTop: "5px" }}><strong>ID:</strong> {post.id}</div>
                        <div style={{ marginTop: "5px" }}><strong>Images:</strong> {imgs.length} images</div>
                        <div style={{ marginTop: "5px" }}><strong>Domain:</strong> {post.domain}</div>
                        <div style={{ marginTop: "5px" }}><strong>Link:</strong> <a href={post.shareurl} target="_blank" rel="noreferrer">{post.shareurl}</a></div>
                        <div style={{ marginTop: "5px" }}><strong>Description:</strong> {getText(post.description).slice(0, 120)}...</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <button onClick={downloadAsPdf} disabled={posts.length === 0 || loading} className="btn-download" style={{ background: posts.length > 0 ? "#16a34a" : "#9ca3af" }}>
            {loading ? "Generating..." : "Download Poster as PDF"}
          </button>
        </div>
      ) : (
        <div className="app-card">
          <h2 className="app-title">Create Magazine</h2>
          <div className="field" style={{ marginTop: 15 }}>
            <label>Magazine Title</label>
            <input className="input" value={magazineTitle} onChange={(e) => setMagazineTitle(e.target.value)} placeholder="Ex: Morning Magazine - 4 Dec" />
          </div>
          <div className="field">
            <label>Creator Name <span>- Will Show On Last Page</span></label>
            <input className="input" value={creatorDetails} onChange={(e) => setCreatorDetails(e.target.value)} placeholder="Ex: Chanikya - Editor, ippoStory" />
          </div>
          <div className="field">
            <label>Post IDs or URLs <span>(Min 3 to Max 10)</span></label>
            <textarea className="textarea" value={urlsText} onChange={(e) => setUrlsText(e.target.value)} rows={5} placeholder="Paste Post ID or URL, one per line..." />
          </div>
          <div className="field">
            <label>Highlight 3 IDs or URLs <span>- Only For Cover Page</span></label>
            <textarea className="textarea" value={highlightText} onChange={(e) => setHighlightText(e.target.value)} rows={3} placeholder="Paste Highlight Post ID or URL, exactly 3, one per line..." />
          </div>
          <button onClick={handleMagazineDownload} disabled={magLoading} className="btn-pdf">
            {magLoading ? 'Generating PDF... Please Wait...' : 'Download as PDF'}
          </button>
          {magMessage && <p className={`message ${magMessage.includes('Error') ? 'error' : 'success'}`}>{magMessage}</p>}
        </div>
      )}
    </div>
  );
}