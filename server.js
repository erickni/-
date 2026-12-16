'use strict'

const express = require('express')
const { Pool } = require('pg')
const { marked } = require('marked')
const crypto = require('crypto')
const path = require('path')

const app = express()
const PORT = process.env.PORT || 3000
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123'
const BLOG_TITLE = process.env.BLOG_TITLE || '我的博客'
const BLOG_AUTHOR = process.env.BLOG_AUTHOR || '你的名字'
const BLOG_DESC = process.env.BLOG_DESC || '写下来，就不会忘。'

const SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update(ADMIN_PASSWORD).digest('hex')
const ADMIN_HASH = crypto.scryptSync(ADMIN_PASSWORD, 'blog-admin-salt', 64).toString('hex')
const ADMIN_COOKIE = crypto.createHash('sha256').update(SECRET + '|admin').digest('hex')

// pg-connection-string lets ?sslmode=require in the URL override the ssl object,
// which turns on full certificate verification against Altare's self-signed cert.
// Strip it and set ssl explicitly.
var connString = process.env.DATABASE_URL || ''
if (connString) {
  try {
    var u = new URL(connString)
    u.searchParams.delete('sslmode')
    connString = u.toString()
  } catch (e) {}
}
delete process.env.PGSSLMODE

const pool = new Pool({
  connectionString: connString || undefined,
  ssl: connString ? { rejectUnauthorized: false } : false,
  max: 5
})

app.set('trust proxy', 1)
app.use(express.urlencoded({ extended: false }))
app.use(express.static(path.join(__dirname, 'public')))

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ))
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a))
  const y = Buffer.from(String(b))
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}

function getCookie(req, name) {
  const raw = req.headers.cookie || ''
  for (const part of raw.split(';')) {
    const [k, ...rest] = part.trim().split('=')
    if (k === name) return decodeURIComponent(rest.join('='))
  }
  return ''
}

function isAdmin(req) {
  return safeEqual(getCookie(req, 'blog_admin'), ADMIN_COOKIE)
}

function readingTime(body) {
  const n = String(body || '').replace(/\s/g, '').length
  return Math.max(1, Math.round(n / 300))
}

function fmtDate(d) {
  const t = new Date(d)
  const p = n => String(n).padStart(2, '0')
  return t.getFullYear() + '-' + p(t.getMonth() + 1) + '-' + p(t.getDate())
}

function page(title, inner) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${esc(BLOG_TITLE)}</title><link rel="stylesheet" href="/style.css"></head><body>
<nav class="nav"><a class="brand" href="/"><span class="mark">写</span><span>${esc(BLOG_TITLE)}</span></a>
<div class="nav-links"><a href="/">文章</a><a href="/about">关于</a><a href="/zoumadeng.html">走马灯</a><a href="/feed.xml">RSS</a></div>
<a class="nav-cta" href="/admin">后台</a></nav>
<main>${inner}</main>
<footer><span>${esc(BLOG_DESC)}</span><span>© ${new Date().getFullYear()} ${esc(BLOG_AUTHOR)}</span></footer>
</body></html>`
}

const SAMPLE_POSTS = [
  {
    slug: 'fang-bu-de', title: '把舍不得，好好安放', excerpt: '我们总以为记住就是留住。后来才明白，有些东西要好好告别，才能真正留下。',
    tags: '随笔,告别', body: `整理旧硬盘的时候，翻出很多照片。有一张是很多年前的夏天，窗台上放着一盆快枯的植物，阳光斜斜地照进来。我盯着它看了很久，却怎么也想不起那天发生了什么。

原来记忆不是被存进文件夹就留下了。它需要在某个时刻，被重新看见一次。

## 告别是一种整理

所以就有了「走马灯」这个想法：选一个文件夹，让里面的照片和影像随机浮现、慢慢淡去，像一场安静的告别仪式。看完了，由你自己确认，再把空间留给新的日子。

> 告别不是否定曾经，而是承认：这一段已经走完了。

它不伟大，也不神奇。只是一个让我能认真说再见的借口。但有时候，人就是需要这样一个借口。`
  },
  {
    slug: 'local-first', title: '做一件只属于本地的事', excerpt: '一个不需要服务器、不上传照片的网页，反而让我更安心。技术有时候应该少做一点。',
    tags: '开发,随想', body: `我们每天用的大多数东西，都放在别人的电脑上。方便是真的，但有一天不方便了，你才会想起这件事。

所以我决定反过来做：整个应用只有一个 HTML 文件，用浏览器提供的文件夹访问能力，在本地读取、在本地展示、在本地删除。没有后端，没有数据库，没有一次上传。

## 少做一点，反而更难

没有服务器意味着所有状态都在页面里，权限要重新申请，刷新后要重新开始。这些限制很烦人，但它们也逼着我把「安全」放在「方便」前面：中止即零删除，删除前再核对一次文件夹内容。

技术不总是要更多。有时候，最好的功能是——它什么都没拿走。`
  },
  {
    slug: 'new-space', title: '给新的日子留出空间', excerpt: '收拾房间、清理相册、删掉一些旧对话。空出来的地方，不是为了装下更多，而是为了能喘口气。',
    tags: '生活', body: `最近发现，舍不得的东西越多，越难往前走。不是因为它们有多重要，而是它们占着位置，让新的东西进不来。

于是开始一点点地收拾：一个抽屉、一个相册、一个再也不会打开的文件夹。每清掉一点，心里就轻一点。

> 我记得，也继续向前。

如果你也有一段想好好安放的记忆，希望这个小小的工具能陪你走完最后一程。然后，带着记忆，继续生活。`
  }
]

async function initDb() {
  await pool.query(`CREATE TABLE IF NOT EXISTS posts (
    id SERIAL PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    excerpt TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    published BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`)
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM posts')
  if (rows[0].n === 0) {
    for (const p of SAMPLE_POSTS) {
      await pool.query(
        'INSERT INTO posts (slug,title,excerpt,tags,body) VALUES ($1,$2,$3,$4,$5)',
        [p.slug, p.title, p.excerpt, p.tags, p.body]
      )
    }
  }
}

app.get('/', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM posts ORDER BY created_at DESC')
    const list = rows.map(p => `<article class="post-row">
      <div class="post-date"><span>${esc(fmtDate(p.created_at).slice(0, 4))}</span><strong>${esc(fmtDate(p.created_at).slice(5).replace('-', '.'))}</strong></div>
      <div class="post-main"><div class="tags">${(p.tags || '').split(',').filter(Boolean).map(t => `<span>${esc(t.trim())}</span>`).join('')}</div>
      <h2><a href="/post/${encodeURIComponent(p.slug)}">${esc(p.title)}</a></h2>
      <p class="excerpt">${esc(p.excerpt)}</p>
      <span class="more">阅读全文 → · 约 ${readingTime(p.body)} 分钟${p.published ? '' : ' · 草稿'}</span></div></article>`).join('')
    res.send(page('文章', `<section class="hero"><span class="kicker">你好，我是 ${esc(BLOG_AUTHOR)}</span>
      <h1>写下来，<em>就不会忘。</em></h1><p>${esc(BLOG_DESC)}</p><a class="btn" href="#posts">读文章</a>
      <a class="btn ghost" href="/zoumadeng.html">看看走马灯</a></section>
      <section class="block"><div class="section-head"><span class="kicker">Writing</span><h2>最近的文章</h2><span>共 ${rows.length} 篇</span></div>
      <div class="post-list">${list || '<p class="empty">还没有文章，去后台写一篇吧。</p>'}</div></section>`))
  } catch (e) {
    res.status(500).send(page('出错', `<p class="empty">数据库连不上：${esc(e.message)}</p>`))
  }
})

app.get('/post/:slug', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM posts WHERE slug=$1', [req.params.slug])
    if (!rows.length) return res.status(404).send(page('没找到', '<p class="empty">这篇文章不存在。</p>'))
    const p = rows[0]
    const tags = (p.tags || '').split(',').filter(Boolean).map(t => `<span>${esc(t.trim())}</span>`).join('')
    res.send(page(p.title, `<article class="article"><div class="tags">${tags}</div>
      <h1>${esc(p.title)}</h1><time>${esc(fmtDate(p.created_at))} · 约 ${readingTime(p.body)} 分钟</time>
      <div class="content">${marked.parse(p.body)}</div>
      <div class="article-foot"><a class="btn ghost" href="/">← 回到文章列表</a></div></article>`))
  } catch (e) {
    res.status(500).send(page('出错', `<p class="empty">${esc(e.message)}</p>`))
  }
})

app.get('/about', (req, res) => {
  res.send(page('关于', `<article class="article"><h1>关于我</h1>
    <div class="content"><p>我习惯把说不清楚的情绪，写成文字，或者做成可以打开的东西。</p>
    <p>我相信告别不是否定曾经，而是给接下来的生活腾出一点空间。</p>
    <p>这个博客跑在 Altare 的免费套餐上，文章存在数据库里，在后台网页直接写。</p></div>
    <div class="article-foot"><a class="btn ghost" href="/">← 回到文章列表</a></div></article>`))
})

app.get('/feed.xml', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM posts WHERE published=true ORDER BY created_at DESC LIMIT 20')
    const items = rows.map(p => `<item><title>${esc(p.title)}</title><link>${esc('/post/' + p.slug)}</link>
<guid>${esc(p.slug)}</guid><pubDate>${new Date(p.created_at).toUTCString()}</pubDate><description>${esc(p.excerpt)}</description></item>`).join('')
    res.type('application/rss+xml').send(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
<title>${esc(BLOG_TITLE)}</title><link>/</link><description>${esc(BLOG_DESC)}</description>${items}</channel></rss>`)
  } catch (e) {
    res.status(500).send('error')
  }
})

function adminForm(p) {
  p = p || {}
  return `<form method="post" action="/admin/save" class="form">
    <input type="hidden" name="id" value="${esc(p.id || '')}">
    <label>标题<input name="title" required value="${esc(p.title || '')}"></label>
    <label>网址标识 slug（英文，唯一）<input name="slug" required value="${esc(p.slug || '')}" placeholder="my-first-post"></label>
    <label>摘要<textarea name="excerpt" rows="2">${esc(p.excerpt || '')}</textarea></label>
    <label>标签（逗号分隔）<input name="tags" value="${esc(p.tags || '')}" placeholder="随笔,生活"></label>
    <label>正文（支持 Markdown）<textarea name="body" rows="16" required>${esc(p.body || '')}</textarea></label>
    <label class="check"><input type="checkbox" name="published" value="1" ${p.published === false ? '' : 'checked'}> 发布（不勾选则存为草稿）</label>
    <button class="btn" type="submit">保存文章</button>
  </form>`
}

app.get('/admin', async (req, res) => {
  if (!isAdmin(req)) {
    return res.send(page('后台登录', `<section class="login"><h1>后台登录</h1>
      <form method="post" action="/admin/login" class="form"><label>密码<input type="password" name="password" required></label>
      <button class="btn" type="submit">登录</button></form></section>`))
  }
  try {
    const { rows } = await pool.query('SELECT id,title,slug,published,created_at FROM posts ORDER BY created_at DESC')
    const list = rows.map(p => `<div class="admin-row"><span>${esc(p.title)} ${p.published ? '' : '<em>草稿</em>'}</span>
      <span><a href="/post/${encodeURIComponent(p.slug)}">查看</a> · <a href="/admin/edit/${p.id}">编辑</a> ·
      <form method="post" action="/admin/delete/${p.id}" style="display:inline"><button class="linkbtn" type="submit" onclick="return confirm('确定删除？')">删除</button></form></span></div>`).join('')
    res.send(page('后台', `<section class="admin"><div class="section-head"><span class="kicker">Admin</span><h1>文章管理</h1>
      <a class="btn" href="/admin/new">写新文章</a></div>${list || '<p class="empty">还没有文章。</p>'}
      <form method="post" action="/admin/logout" style="margin-top:24px"><button class="btn ghost" type="submit">退出登录</button></form></section>`))
  } catch (e) {
    res.status(500).send(page('出错', `<p class="empty">${esc(e.message)}</p>`))
  }
})

app.post('/admin/login', (req, res) => {
  if (safeEqual(String(req.body.password || ''), ADMIN_PASSWORD) ||
      safeEqual(crypto.scryptSync(String(req.body.password || ''), 'blog-admin-salt', 64).toString('hex'), ADMIN_HASH)) {
    res.setHeader('Set-Cookie', `blog_admin=${ADMIN_COOKIE}; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800`)
    return res.redirect('/admin')
  }
  res.status(401).send(page('登录失败', '<p class="empty">密码不对。<a href="/admin">再试一次</a></p>'))
})

app.post('/admin/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'blog_admin=; HttpOnly; Path=/; Max-Age=0')
  res.redirect('/')
})

app.get('/admin/new', (req, res) => {
  if (!isAdmin(req)) return res.redirect('/admin')
  res.send(page('写新文章', `<section class="admin"><h1>写新文章</h1>${adminForm()}</section>`))
})

app.get('/admin/edit/:id', async (req, res) => {
  if (!isAdmin(req)) return res.redirect('/admin')
  try {
    const { rows } = await pool.query('SELECT * FROM posts WHERE id=$1', [req.params.id])
    if (!rows.length) return res.status(404).send(page('没找到', '<p class="empty">文章不存在。</p>'))
    res.send(page('编辑文章', `<section class="admin"><h1>编辑文章</h1>${adminForm(rows[0])}</section>`))
  } catch (e) {
    res.status(500).send(page('出错', `<p class="empty">${esc(e.message)}</p>`))
  }
})

app.post('/admin/save', async (req, res) => {
  if (!isAdmin(req)) return res.redirect('/admin')
  const { id, title, slug, excerpt, tags, body } = req.body
  const published = req.body.published === '1'
  try {
    if (id) {
      await pool.query('UPDATE posts SET title=$1,slug=$2,excerpt=$3,tags=$4,body=$5,published=$6,updated_at=now() WHERE id=$7',
        [title, slug, excerpt || '', tags || '', body, published, id])
    } else {
      await pool.query('INSERT INTO posts (title,slug,excerpt,tags,body,published) VALUES ($1,$2,$3,$4,$5,$6)',
        [title, slug, excerpt || '', tags || '', body, published])
    }
    res.redirect('/admin')
  } catch (e) {
    res.status(400).send(page('保存失败', `<p class="empty">保存失败（slug 可能重复）：${esc(e.message)} <a href="/admin">返回</a></p>`))
  }
})

app.post('/admin/delete/:id', async (req, res) => {
  if (!isAdmin(req)) return res.redirect('/admin')
  try {
    await pool.query('DELETE FROM posts WHERE id=$1', [req.params.id])
    res.redirect('/admin')
  } catch (e) {
    res.status(500).send(page('出错', `<p class="empty">${esc(e.message)}</p>`))
  }
})

initDb().then(() => {
  app.listen(PORT, '0.0.0.0', () => console.log(`Blog listening on 0.0.0.0:${PORT}`))
}).catch(err => {
  console.error('Database init failed:', err)
  app.listen(PORT, '0.0.0.0', () => console.log(`Blog listening (no database) on ${PORT}`))
})
