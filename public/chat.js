(function () {
  function longDateLabel(day) {
    var parts = day.split('-')
    return parts[0] + '年' + Number(parts[1]) + '月' + Number(parts[2]) + '日'
  }

  document.addEventListener('click', function (event) {
    var divider = event.target.closest('.day-divider, .search-day-divider')
    if (!divider) return
    var expanded = divider.getAttribute('aria-expanded') !== 'true'
    divider.setAttribute('aria-expanded', String(expanded))
    var label = divider.querySelector('span')
    if (label) label.textContent = expanded ? longDateLabel(divider.dataset.day) : divider.dataset.shortLabel
    document.querySelectorAll('.entry-message[data-day]').forEach(function (item) {
      if (item.dataset.day !== divider.dataset.day) return
      var time = item.querySelector('time[data-full-time]')
      if (time) time.textContent = expanded ? time.dataset.fullTime : time.dataset.shortTime
    })
  })

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return
    document.querySelectorAll('.entry-actions.open').forEach(function (actions) {
      actions.classList.remove('open')
      actions.querySelector('.message-menu-toggle').setAttribute('aria-expanded', 'false')
    })
  })

  document.addEventListener('click', function (event) {
    var toggle = event.target.closest('.message-menu-toggle')
    document.querySelectorAll('.entry-actions.open').forEach(function (actions) {
      if (toggle && actions.contains(toggle)) return
      actions.classList.remove('open')
      actions.querySelector('.message-menu-toggle').setAttribute('aria-expanded', 'false')
    })
    if (!toggle) return
    var actions = toggle.closest('.entry-actions')
    var open = actions.classList.toggle('open')
    toggle.setAttribute('aria-expanded', String(open))
  })

  var timeline = document.getElementById('timeline')
  var form = document.getElementById('write')
  var input = document.getElementById('entry-body')
  if (!timeline || !form || !input) return

  var sendButton = form.querySelector('button[type="submit"]')
  var state = document.getElementById('save-state')

  function syncSendButton() {
    sendButton.disabled = !input.value.trim()
  }

  function resizeInput() {
    input.style.height = 'auto'
    input.style.height = Math.min(input.scrollHeight, 220) + 'px'
  }

  var beijingDateTimeFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  })

  function beijingParts(date) {
    return beijingDateTimeFormatter.formatToParts(date).reduce(function (parts, part) {
      if (part.type !== 'literal') parts[part.type] = part.value
      return parts
    }, {})
  }

  function dateKey(date) {
    var parts = beijingParts(date)
    return parts.year + '-' + parts.month + '-' + parts.day
  }

  function dateOffsetKey(day, offsetDays) {
    var date = new Date(day + 'T00:00:00Z')
    date.setUTCDate(date.getUTCDate() + offsetDays)
    return date.toISOString().slice(0, 10)
  }

  function dateLabel(day) {
    var today = dateKey(new Date())
    if (day === today) return '今天'
    if (day === dateOffsetKey(today, -1)) return '昨天'
    return day
  }

  function makeElement(tag, className, text) {
    var element = document.createElement(tag)
    if (className) element.className = className
    if (text !== undefined) element.textContent = text
    return element
  }

  function appendBody(container, text) {
    String(text).split(/\n{2,}/).forEach(function (paragraph) {
      var p = makeElement('p')
      paragraph.split('\n').forEach(function (line, index) {
        if (index) p.appendChild(document.createElement('br'))
        p.appendChild(document.createTextNode(line))
      })
      container.appendChild(p)
    })
  }

  function appendMessage(data) {
    var date = new Date(data.created_at)
    var day = dateKey(date)
    var previousMessages = timeline.querySelectorAll('.entry-message')
    var previous = previousMessages[previousMessages.length - 1]
    var empty = timeline.querySelector('.empty-timeline')
    if (empty) empty.remove()

    if (!previous || previous.dataset.day !== day) {
      var divider = makeElement('button', 'day-divider')
      divider.type = 'button'
      divider.dataset.day = day
      divider.dataset.shortLabel = dateLabel(day)
      divider.setAttribute('aria-expanded', 'false')
      divider.setAttribute('aria-label', '点击查看具体日期')
      divider.appendChild(makeElement('span', '', dateLabel(day)))
      timeline.appendChild(divider)
    }

    var article = makeElement('article', 'entry-message')
    article.id = 'entry-' + data.id
    article.dataset.day = day

    var meta = makeElement('div', 'entry-message-meta')
    var parts = beijingParts(date)
    var shortTime = parts.hour + ':' + parts.minute
    var fullTime = Number(parts.year) + '年' + Number(parts.month) + '月' + Number(parts.day) + '日 ' + shortTime
    var time = makeElement('time', '', shortTime)
    time.dataset.shortTime = shortTime
    time.dataset.fullTime = fullTime
    meta.appendChild(time)

    var row = makeElement('div', 'entry-message-row')
    var actions = makeElement('div', 'entry-actions')
    var menuToggle = makeElement('button', 'message-menu-toggle', '···')
    menuToggle.type = 'button'
    menuToggle.setAttribute('aria-label', '更多操作')
    menuToggle.setAttribute('aria-expanded', 'false')
    var menu = makeElement('div', 'message-menu')
    var recallUntil = date.getTime() + 60000
    if (recallUntil > Date.now()) {
      var recallForm = document.createElement('form')
      recallForm.className = 'inline-form recall-form'
      recallForm.method = 'post'
      recallForm.action = '/admin/recall/' + encodeURIComponent(data.id)
      recallForm.dataset.recallUntil = String(recallUntil)
      var recallButton = makeElement('button', 'linkbtn', '撤回')
      recallButton.type = 'submit'
      recallForm.appendChild(recallButton)
      menu.appendChild(recallForm)
    }

    var deleteForm = document.createElement('form')
    deleteForm.className = 'inline-form'
    deleteForm.method = 'post'
    deleteForm.action = '/admin/delete/' + encodeURIComponent(data.id)
    deleteForm.addEventListener('submit', function (event) {
      if (!window.confirm('确定删除？')) event.preventDefault()
    })
    var next = document.createElement('input')
    next.type = 'hidden'
    next.name = 'next'
    next.value = '/diary'
    deleteForm.appendChild(next)
    deleteForm.appendChild(makeElement('button', 'linkbtn', '删除'))
    menu.appendChild(deleteForm)
    actions.append(menuToggle, menu)

    var bubble = makeElement('div', 'entry-bubble')
    var body = makeElement('div', 'entry-body')
    appendBody(body, data.body)
    bubble.appendChild(body)

    var avatar = makeElement('span', 'message-avatar', '我')
    avatar.setAttribute('aria-hidden', 'true')

    row.append(actions, bubble, avatar)
    article.append(meta, row)
    timeline.appendChild(article)
    expireRecallForms()
    timeline.scrollTop = timeline.scrollHeight

  }

  var hash = window.location.hash
  var target = /^#entry-\d+$/.test(hash) ? document.getElementById(hash.slice(1)) : null
  if (target) timeline.scrollTop = target.offsetTop - timeline.offsetTop
  else timeline.scrollTop = timeline.scrollHeight
  if (hash === '#write') input.focus({ preventScroll: true })

  function expireRecallForms() {
    document.querySelectorAll('.recall-form').forEach(function (recallForm) {
      var remaining = Number(recallForm.dataset.recallUntil) - Date.now()
      if (remaining <= 0) recallForm.remove()
      else window.setTimeout(function () { recallForm.remove() }, Math.min(remaining, 60000))
    })
  }
  expireRecallForms()

  document.addEventListener('submit', async function (event) {
    var recallForm = event.target.closest('.recall-form')
    if (!recallForm) return
    event.preventDefault()
    var button = recallForm.querySelector('button')
    button.disabled = true
    try {
      var response = await fetch(recallForm.action, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new URLSearchParams(new FormData(recallForm)),
        credentials: 'same-origin'
      })
      var result = await response.json()
      if (!response.ok) throw new Error(result.error || '撤回失败')

      var article = recallForm.closest('.entry-message')
      article.classList.add('recalled-message')
      article.replaceChildren(makeElement('div', 'recall-notice', '你撤回了一条消息'))
    } catch (error) {
      if (state) {
        state.textContent = error.message || '撤回失败'
        state.className = 'save-error'
      }
      if (error.message && error.message.indexOf('超过 1 分钟') !== -1) recallForm.remove()
      else button.disabled = false
    }
  })

  input.addEventListener('input', function () {
    resizeInput()
    syncSendButton()
    state.textContent = ''
    state.className = 'save-state'
  })
  syncSendButton()
  input.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && !event.isComposing &&
        (event.ctrlKey || event.metaKey || !event.shiftKey)) {
      event.preventDefault()
      form.requestSubmit()
    }
  })

  form.addEventListener('submit', async function (event) {
    event.preventDefault()
    if (!input.value.trim() || sendButton.disabled) return
    var payload = new URLSearchParams(new FormData(form))
    sendButton.disabled = true
    input.disabled = true
    state.textContent = '保存中…'
    state.className = ''

    try {
      var response = await fetch(form.action, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: payload,
        credentials: 'same-origin'
      })
      var result = await response.json()
      if (!response.ok) {
        throw new Error(result.error || '发送失败')
      }

      appendMessage(result)
      input.value = ''
      resizeInput()
      state.textContent = '已保存'
      state.className = 'save-success'
    } catch (error) {
      state.textContent = '发送失败，内容还在这里；请重试'
      state.className = 'save-error'
    } finally {
      input.disabled = false
      syncSendButton()
      input.focus({ preventScroll: true })
    }
  })
})()
