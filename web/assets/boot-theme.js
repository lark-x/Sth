(function () {
  try {
    var root = document.documentElement
    var raw = null
    try { raw = localStorage.getItem('sth.reader.v1') } catch (e) {}
    var saved = {}
    if (raw) {
      try {
        var parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object') saved = parsed
      } catch (e) {}
    }

    var theme = saved.theme === 'night' ? 'night' : 'day'
    var density = /^(compact|comfortable)$/.test(saved.density) ? saved.density : 'compact'
    var size = /^(small|normal|large|xl)$/.test(saved.size) ? saved.size : 'normal'
    var measure = /^(short|normal|wide)$/.test(saved.measure) ? saved.measure : 'normal'
    var spacing = /^(compact|normal|relaxed)$/.test(saved.spacing) ? saved.spacing : 'normal'

    root.dataset.theme = theme
    root.dataset.density = density
    root.classList.toggle('dark', theme === 'night')
    root.dataset.size = size
    root.dataset.measure = measure
    root.dataset.spacing = spacing

    var isMobile = window.matchMedia && window.matchMedia('(max-width: 63.999rem)').matches
    var isGrouped = isMobile && /^\/(settings|jobs|tasks|generations|generation-batches)(\/|$)/.test(location.pathname)
    if (isGrouped) root.dataset.mobileSurface = 'grouped'

    var color = theme === 'night' ? '#1c1b18' : '#f5f4ee'
    var themeMeta = document.querySelector('meta[name="theme-color"]')
    if (themeMeta) themeMeta.setAttribute('content', color)
    var statusMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
    if (statusMeta) statusMeta.setAttribute('content', theme === 'night' ? 'black' : 'default')
  } catch (e) {}
})()
