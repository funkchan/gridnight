(() => {
  const all = (root, selector) => Array.from(root.querySelectorAll(selector))
  function update(section) {
    const selected = section.querySelector('[aria-pressed=true]').dataset.filter
    const query = section.querySelector('input')?.value.trim().toLowerCase() || ''
    let visible = 0
    for (const row of all(section, '[data-tags]')) {
      row.hidden = !row.dataset.tags.split(' ').includes(selected) ||
        !(row.dataset.search || '').toLowerCase().includes(query)
      if (!row.hidden) visible++
    }
    section.querySelector('.empty').hidden = visible > 0
  }
  for (const section of all(document, 'section:has(.tools)')) {
    const buttons = all(section, '[data-filter]')
    buttons.forEach(button => button.addEventListener('click', () => {
      buttons.forEach(b => b.setAttribute('aria-pressed', String(b === button)))
      update(section)
    }))
    section.querySelector('input')?.addEventListener('input', () => update(section))
    update(section)
  }
  function expand(row, open) {
    row.classList.toggle('selected', open)
    row.querySelector('button').setAttribute('aria-expanded', String(open))
    row.nextElementSibling.hidden = !open
  }
  for (const row of all(document, '.endpoint')) {
    row.addEventListener('click', () => expand(row, row.nextElementSibling.hidden))
  }
  for (const link of all(document, '.inspect')) {
    link.addEventListener('click', () => {
      const matrix = document.getElementById('matrix')
      matrix.querySelector('input').value = ''
      matrix.querySelector('[data-filter="0"]').click()
      const row = document.getElementById(link.hash.slice(1))
      expand(row, true)
      matrix.querySelector('.scroll').scrollLeft = 0
      row.querySelector('button').focus({preventScroll:true})
      row.scrollIntoView({block:'center'})
    })
  }
  for (const button of all(document, '[data-sort]')) {
    button.addEventListener('click', () => {
      const table = button.closest('table')
      const index = Number(button.dataset.sort)
      const desc = button.parentNode.getAttribute('aria-sort') === 'ascending'
      all(table,'th[aria-sort]').forEach(th => th.removeAttribute('aria-sort'))
      button.parentNode.setAttribute('aria-sort', desc ? 'descending' : 'ascending')
      const rows = all(table, 'tbody tr')
      rows.sort((a,b) => {
        const x = a.cells[index], y = b.cells[index]
        const order = index ? Number(x.dataset.value) - Number(y.dataset.value) : x.textContent.localeCompare(y.textContent)
        return desc ? -order : order
      })
      table.tBodies[0].append(...rows)
    })
  }
  for (const button of all(document, '[data-copy]')) {
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(button.dataset.copy)
      } catch {
        const field = document.createElement('textarea')
        field.value = button.dataset.copy
        document.body.append(field)
        field.select()
        const copied = document.execCommand('copy')
        field.remove()
        button.focus()
        if (!copied) return window.prompt('Copy commit', button.dataset.copy)
      }
      button.textContent = 'Copied ✓'
      setTimeout(() => {button.textContent = 'Copy'}, 1800)
    })
  }
  document.getElementById('print')?.addEventListener('click', () => window.print())
})()
