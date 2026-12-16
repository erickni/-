'use strict'

const express = require('express')
const { Pool } = require('pg')
const { marked } = require('marked')
const crypto = require('crypto')
const path = require('path')

const app = express()
const PORT = process.env.PORT || 3000
const JOURNAL_PASSWORD = process.env.JOURNAL_PASSWORD || process.env.ADMIN_PASSWORD || ''
const BLOG_TITLE = process.env.BLOG_TITLE || '私人日记'
const BLOG_AUTHOR = process.env.BLOG_AUTHOR || '我'
const BLOG_DESC = process.env.BLOG_DESC || '把今天写下来，留给自己慢慢读。'

const SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update(JOURNAL_PASSWORD).digest('hex')
const JOURNAL_COOKIE = 'journal_session'
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 90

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
app.get('/style.css', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600')
  res.sendFile(path.join(__dirname, 'public', 'style.css'))
})
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
  if (req.path === '/' || req.path === '/enter' || req.path === '/login' || isAdmin(req)) return next()
  return res.status(401).send(lockPage(''))
})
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
    if (k === name) {
      try { return decodeURIComponent(rest.join('=')) } catch (e) { return '' }
    }
  }
  return ''
}

function sessionSignature(expires) {
  return crypto.createHmac('sha256', SECRET).update(JOURNAL_PASSWORD + '|' + String(expires)).digest('hex')
}

function isAdmin(req) {
  const token = getCookie(req, JOURNAL_COOKIE).split('.')
  if (token.length !== 2) return false
  const expires = Number(token[0])
  if (!Number.isSafeInteger(expires) || expires <= Date.now()) return false
  return safeEqual(token[1], sessionSignature(expires))
}

function lockPage(message) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0a1420"><title>私人日记 · ${esc(BLOG_TITLE)}</title><link rel="stylesheet" href="/style.css"></head>
<body class="locked-body"><main class="lock-screen">
  <div class="lock-orbit lock-orbit-one"></div><div class="lock-orbit lock-orbit-two"></div>
  <div class="lock-mark" aria-hidden="true">日</div>
  <span class="eyebrow"><i></i> PRIVATE JOURNAL</span>
  <h1>留给自己的<br><em>一页日记。</em></h1>
  <p>这是一个私人空间。输入你的密码，继续写下今天。</p>
  <form method="post" action="/login" class="unlock-form">
    <label class="sr-only" for="journal-password">日记密码</label>
    <input id="journal-password" type="password" name="password" placeholder="输入访问密码" autocomplete="current-password" required autofocus>
    <button type="submit" aria-label="打开日记">打开日记 <span aria-hidden="true">→</span></button>
  </form>
  ${message ? `<p class="lock-error">${esc(message)}</p>` : ''}
  <small class="lock-foot">只有知道密码的人，才能阅读这里的内容。</small>
</main></body></html>`
}

function coverPage() {
  const date = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date())
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0a1420"><title>Quiet Space</title><link rel="stylesheet" href="/style.css"></head>
<body class="cover-body"><main class="cover-shell">
  <span class="cover-kicker">A QUIET SPACE · ${date}</span>
  <h1>留一点空白，<br><em>给今天。</em></h1>
  <p>有些事不需要马上有答案。<br>今天，就先到这里。</p>
  <button id="cover-secret" class="cover-mark" type="button" aria-label="进入">日</button>
  <span class="cover-date">PRIVATE / PERSONAL / OFFLINE IN SPIRIT</span>
</main>
<script>
  document.getElementById('cover-secret').addEventListener('click', function () {
    window.location.assign('/enter')
  })
</script></body></html>`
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
<meta name="theme-color" content="#0a1420"><meta name="description" content="${esc(BLOG_DESC)}">
<title>${esc(title)} · ${esc(BLOG_TITLE)}</title><link rel="stylesheet" href="/style.css"></head><body>
<nav class="site-nav"><div class="nav-inner">
  <a class="brand" href="/diary"><span class="brand-mark">日</span><span class="brand-copy"><strong>${esc(BLOG_TITLE)}</strong><small>PRIVATE JOURNAL</small></span></a>
  <div class="nav-links"><a href="/diary">日记</a><a href="/about">关于</a><a href="/zoumadeng.html">小工具</a></div>
  <form method="post" action="/admin/logout" class="nav-logout"><button type="submit">锁上日记 <span aria-hidden="true">↗</span></button></form>
</div></nav>
<main class="site-main">${inner}</main>
<footer class="site-footer"><div class="footer-inner">
  <a class="footer-brand" href="/diary">${esc(BLOG_TITLE)}<span> · </span>${esc(BLOG_AUTHOR)}</a>
  <span>${esc(BLOG_DESC)}</span>
  <span>© ${new Date().getFullYear()}</span>
</div></footer>
</body></html>`
}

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
}

app.get('/', (req, res) => {
  res.send(coverPage())
})

app.get('/enter', (req, res) => {
  if (isAdmin(req)) return res.redirect('/diary')
  res.send(lockPage(''))
})

app.get('/login', (req, res) => {
  if (isAdmin(req)) return res.redirect('/diary')
  res.send(lockPage(''))
})

const failedLogins = new Map()
app.post('/login', (req, res) => {
  if (!JOURNAL_PASSWORD) {
    return res.status(503).send(lockPage('站点尚未设置访问密码，请稍后再试。'))
  }
  const now = Date.now()
  const key = String(req.ip || 'unknown')
  const record = failedLogins.get(key)
  if (record && record.until > now && record.count >= 8) {
    return res.status(429).send(lockPage('尝试次数太多，请稍后再试。'))
  }
  if (!safeEqual(String(req.body.password || ''), JOURNAL_PASSWORD)) {
    const active = record && record.until > now ? record : { count: 0, until: now + 15 * 60 * 1000 }
    active.count++
    failedLogins.set(key, active)
    return res.status(401).send(lockPage('密码不正确，再试一次。'))
  }
  failedLogins.delete(key)
  const expires = Date.now() + SESSION_TTL_SECONDS * 1000
  const token = `${expires}.${sessionSignature(expires)}`
  const secure = req.secure ? '; Secure' : ''
  res.setHeader('Set-Cookie', `${JOURNAL_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${SESSION_TTL_SECONDS}${secure}`)
  const nextPath = String(req.body.next || '/diary')
  res.redirect(nextPath.startsWith('/') && !nextPath.startsWith('//') ? nextPath : '/diary')
})

app.get('/diary', async (req, res) => {
  try {
    const search = String(req.query.q || '').trim().slice(0, 100)
    const monthValue = String(req.query.month || '')
    const month = /^\d{4}-\d{2}$/.test(monthValue) ? monthValue : ''
    const { rows: monthRows } = await pool.query(
      `SELECT DISTINCT to_char(created_at, 'YYYY-MM') AS month
       FROM posts WHERE published=true ORDER BY month DESC`
    )
    const { rows } = await pool.query(
      `SELECT * FROM posts
       WHERE published=true
         AND ($1 = '' OR title ILIKE '%' || $1 || '%' OR excerpt ILIKE '%' || $1 || '%' OR body ILIKE '%' || $1 || '%' OR tags ILIKE '%' || $1 || '%')
         AND ($2 = '' OR to_char(created_at, 'YYYY-MM') = $2)
       ORDER BY created_at DESC, id DESC`,
      [search, month]
    )
    const featured = rows[0]
    const featuredTags = featured ? (featured.tags || '').split(',').filter(Boolean)
      .map(t => `<span class="tag">${esc(t.trim())}</span>`).join('') : ''
    const featuredHtml = featured ? `<article class="featured-post">
      <div class="featured-top"><span class="post-index">01 <i>/ ${String(rows.length).padStart(2, '0')}</i></span>
        <time>${esc(fmtDate(featured.created_at))}</time></div>
      <div class="tags">${featuredTags}</div>
      <h3><a href="/post/${encodeURIComponent(featured.slug)}">${esc(featured.title)}</a></h3>
      <p>${esc(featured.excerpt)}</p>
      <a class="read-link" href="/post/${encodeURIComponent(featured.slug)}">读这篇日记 <span aria-hidden="true">↗</span>
        <small>约 ${readingTime(featured.body)} 分钟</small></a>
      <span class="featured-watermark" aria-hidden="true">01</span>
    </article>` : `<div class="empty-state"><span class="empty-mark">—</span><h3>${search || month ? '没有找到这段记录。' : '第一页，等你写下。'}</h3>
      <p>${search || month ? '换个关键词或月份试试。' : '不需要整理好情绪，先写下来就好。'}</p>
      <a class="text-link" href="${search || month ? '/diary' : '/admin/new'}">${search || month ? '清除筛选 ↗' : '写第一篇日记 ↗'}</a></div>`
    const list = rows.slice(1).map((p, i) => {
      const tags = (p.tags || '').split(',').filter(Boolean)
        .map(t => `<span class="tag">${esc(t.trim())}</span>`).join('')
      return `<article class="post-row">
        <span class="row-index">${String(i + 2).padStart(2, '0')}</span>
        <div class="post-main"><div class="post-row-meta"><time>${esc(fmtDate(p.created_at))}</time><div class="tags">${tags}</div></div>
          <h3><a href="/post/${encodeURIComponent(p.slug)}">${esc(p.title)}</a></h3>
          <p>${esc(p.excerpt)}</p>
          <a class="row-read" href="/post/${encodeURIComponent(p.slug)}">翻开 <span aria-hidden="true">↗</span></a>
        </div></article>`
    }).join('')
    const monthOptions = monthRows.map(row =>
      `<option value="${esc(row.month)}"${month === row.month ? ' selected' : ''}>${esc(row.month)}</option>`
    ).join('')
    const searchStatus = search || month
      ? `<span class="filter-result">找到 ${rows.length} 篇</span><a class="filter-clear" href="/diary">清除</a>`
      : `<span class="filter-result">${rows.length} 篇记录</span>`

    res.send(page('日记', `<section class="diary-head">
      <div><span class="eyebrow"><i></i> YOUR PRIVATE SPACE</span>
        <h1>先把今天，<br><em>写下来。</em></h1>
        <p>不用讲道理，也不用把情绪整理好。<br>只要把它放下来，这里会替你留着。</p></div>
      <a class="new-entry" href="/admin/new"><span>＋</span> 写一篇</a>
    </section>
    <section class="diary-tools" aria-label="筛选日记">
      <form class="diary-filters" method="get" action="/diary">
        <label class="sr-only" for="diary-search">关键词搜索</label>
        <input id="diary-search" type="search" name="q" value="${esc(search)}" placeholder="搜一句话、一个词…">
        <label class="sr-only" for="diary-month">按月份查看</label>
        <select id="diary-month" name="month"><option value="">所有月份</option>${monthOptions}</select>
        <button type="submit" class="filter-submit">筛选</button>
      </form>
      <div class="diary-tools-side">${searchStatus}<a class="random-link" href="/random">随机翻一篇 <span aria-hidden="true">↻</span></a></div>
    </section>
    <section class="writing-section diary-listing" id="writing">
      <div class="section-heading"><div><span class="eyebrow">NOTHING TO EXPLAIN</span><h2>${search || month ? '筛选结果' : '留下来的片段'}</h2></div>
        <span class="post-count">${String(rows.length).padStart(2, '0')} 篇</span></div>
      <div class="writing-grid">${featuredHtml}<div class="post-list">${list}</div></div>
    </section>
    <section class="tool-strip"><div class="tool-icon" aria-hidden="true">↗</div>
      <div><span class="eyebrow">WHEN YOU NEED A PAUSE</span><h2>走马灯</h2><p>想暂时放下些什么时，可以去那里走一程。</p></div>
      <a class="tool-link" href="/zoumadeng.html">打开小工具 <span>↗</span></a>
    </section>`))
  } catch (e) {
    res.status(500).send(page('暂时无法打开', `<section class="error-state"><span class="eyebrow">暂时离线</span><h1>日记暂时打不开。</h1><p>请稍后再试，数据库内容没有改变。</p></section>`))
  }
})

app.get('/random', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT slug FROM posts WHERE published=true ORDER BY random() LIMIT 1')
    if (!rows.length) return res.redirect('/diary')
    res.redirect('/post/' + encodeURIComponent(rows[0].slug))
  } catch (e) {
    res.redirect('/diary')
  }
})

app.get('/post/:slug', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM posts WHERE slug=$1', [req.params.slug])
    if (!rows.length) return res.status(404).send(page('没找到', '<p class="empty">这篇文章不存在。</p>'))
    const p = rows[0]
    const tags = (p.tags || '').split(',').filter(Boolean).map(t => `<span class="tag">${esc(t.trim())}</span>`).join('')
    res.send(page(p.title, `<article class="article-shell">
      <a class="back-link" href="/diary"><span aria-hidden="true">←</span> 所有日记</a>
      <header class="article-header"><div class="tags">${tags}</div>
        <h1>${esc(p.title)}</h1><p class="article-lead">${esc(p.excerpt)}</p>
        <div class="article-meta"><span>作者 · ${esc(BLOG_AUTHOR)}</span><time>${esc(fmtDate(p.created_at))}</time><span>阅读约 ${readingTime(p.body)} 分钟</span></div>
      </header>
      <div class="content">${marked.parse(p.body)}</div>
      <footer class="article-end"><span class="end-flower" aria-hidden="true">✳</span><p>谢谢你读到这里。</p>
        <a class="text-link" href="/diary">回到日记列表 <span aria-hidden="true">↗</span></a></footer>
    </article>`))
  } catch (e) {
    res.status(500).send(page('出错', `<p class="empty">${esc(e.message)}</p>`))
  }
})

app.get('/about', (req, res) => {
  res.send(page('关于', `<article class="about-page">
    <a class="back-link" href="/diary"><span aria-hidden="true">←</span> 回到日记</a>
        <span class="eyebrow">02 — ABOUT THIS SPACE</span><h1>关于<br><em>这本日记。</em></h1>
    <div class="about-body"><p>你好，我是<strong>${esc(BLOG_AUTHOR)}</strong>。</p>
      <p>这里不是给别人看的故事，也不要求积极。想写什么就写什么：愤怒、委屈、低落、混乱，都可以先放在这里。</p>
      <p>哪天想回头看看，可以搜一个词、按月份翻，或者随机打开一篇。不必马上得出结论。</p>
      <blockquote>你不需要立刻变好。先把心里的话放下来。</blockquote>
      <p>这本日记需要密码才能打开。内容保存在自己的私人空间里，由我在后台记录、修改和发布。</p>
    </div>
    <a class="text-link" href="/diary">回到日记 <span aria-hidden="true">↗</span></a>
  </article>`))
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
    <label>日记标题<input name="title" required value="${esc(p.title || '')}"></label>
    <label>日记链接（可留空自动生成）<input name="slug" value="${esc(p.slug || '')}" placeholder="留空即可"></label>
    <label>开头 / 摘要<textarea name="excerpt" rows="2">${esc(p.excerpt || '')}</textarea></label>
    <label>情绪 / 标签（逗号分隔）<input name="tags" value="${esc(p.tags || '')}" placeholder="焦虑,委屈,愤怒"></label>
    <label>日记正文（支持 Markdown）<textarea name="body" rows="16" required>${esc(p.body || '')}</textarea></label>
    <label class="check"><input type="checkbox" name="published" value="1" ${p.published === false ? '' : 'checked'}> 发布（不勾选则存为草稿）</label>
    <button class="btn" type="submit">保存日记</button>
  </form>`
}

app.get('/admin', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT id,title,slug,published,created_at FROM posts ORDER BY created_at DESC, id DESC')
    const list = rows.map(p => `<div class="admin-row"><span>${esc(p.title)} ${p.published ? '' : '<em>草稿</em>'}</span>
      <span><a href="/post/${encodeURIComponent(p.slug)}">查看</a> · <a href="/admin/edit/${p.id}">编辑</a> ·
      <form method="post" action="/admin/delete/${p.id}" style="display:inline"><button class="linkbtn" type="submit" onclick="return confirm('确定删除？')">删除</button></form></span></div>`).join('')
    res.send(page('日记管理', `<section class="admin"><div class="section-head"><span class="eyebrow">PRIVATE DESK</span><h1>日记管理</h1>
      <a class="btn" href="/admin/new">写一篇日记</a></div>${list || '<p class="empty">这里还空着，写下第一篇日记吧。</p>'}
      <form method="post" action="/admin/logout" style="margin-top:24px"><button class="btn ghost" type="submit">退出登录</button></form></section>`))
  } catch (e) {
    res.status(500).send(page('出错', `<p class="empty">${esc(e.message)}</p>`))
  }
})

app.post('/admin/login', (req, res) => {
  res.redirect('/enter')
})

app.post('/admin/logout', (req, res) => {
  const secure = req.secure ? '; Secure' : ''
  res.setHeader('Set-Cookie', `${JOURNAL_COOKIE}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0${secure}`)
  res.redirect('/')
})

app.get('/admin/new', (req, res) => {
  if (!isAdmin(req)) return res.redirect('/admin')
  res.send(page('写日记', `<section class="admin"><span class="eyebrow">PRIVATE DESK</span><h1>写一篇日记</h1>${adminForm()}</section>`))
})

app.get('/admin/edit/:id', async (req, res) => {
  if (!isAdmin(req)) return res.redirect('/admin')
  try {
    const { rows } = await pool.query('SELECT * FROM posts WHERE id=$1', [req.params.id])
    if (!rows.length) return res.status(404).send(page('没找到', '<p class="empty">文章不存在。</p>'))
    res.send(page('编辑日记', `<section class="admin"><span class="eyebrow">PRIVATE DESK</span><h1>编辑日记</h1>${adminForm(rows[0])}</section>`))
  } catch (e) {
    res.status(500).send(page('出错', `<p class="empty">${esc(e.message)}</p>`))
  }
})

app.post('/admin/save', async (req, res) => {
  if (!isAdmin(req)) return res.redirect('/admin')
  const { id, title, excerpt, tags, body } = req.body
  const enteredSlug = String(req.body.slug || '').trim().toLowerCase()
  const safeSlug = enteredSlug.replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100)
  const slug = safeSlug || ('note-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + crypto.randomBytes(3).toString('hex'))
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
