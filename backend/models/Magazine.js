const mongoose = require('mongoose');

const PostSchema = new mongoose.Schema({
  id: String,
  title: String,
  description: String,
  categoryname: String,
  shareurl: String,
  author: String,
  image: String,
  images: [String],
  thumbnailUrl: String
}, { _id: false });

const MagazineSchema = new mongoose.Schema({
  magazineTitle: { type: String, required: true },
  urls: { type: [String], required: true },
  highlightUrls: { type: [String], required: true },
  creatorDetails: { type: String, required: true },
  posts: [PostSchema],
  highlights: [PostSchema],
  totalPages: { type: Number },
  createdAt: { type: Date, default: Date.now }
});

module.exports = MagazineSchema;