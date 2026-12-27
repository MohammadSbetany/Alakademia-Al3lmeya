// The answers PDF (Requirement 4). Every text comes from `data` as a string, so nothing in a question is ever a command
#let d = json(bytes(sys.inputs.data))
#let day = d.day.split("-").map(int)
#set document(title: d.title, author: (), date: datetime(year: day.at(0), month: day.at(1), day: day.at(2)))
#set page(paper: "a4", margin: (x: 18mm, top: 18mm, bottom: 20mm), footer: context align(center, text(size: 9pt,
  d.page.replace("{number}", str(counter(page).get().first())).replace("{count}", str(counter(page).final().first())))))
#let normal = ("IBM Plex Sans Arabic", "Scheherazade New")
#set text(font: normal, size: 12pt, lang: "ar", dir: rtl, fallback: false)
#set par(leading: 0.95em, spacing: 0.95em)

// Exactly as entered, in its own direction, but always beside its number on the right
#let shown(t) = align(right, text(dir: if t.ltr { ltr } else { rtl }, t.lines.map(l => text(l)).join(linebreak())))

#align(center)[
  #text(size: 15pt, weight: "bold", d.academy)

  #text(size: 13pt, weight: "bold", d.title)
]
#v(0.3em)
#for (label, value) in d.facts { par[*#label:* #value] }
#if d.note != none { par(d.note) }
#line(length: 100%, stroke: 0.5pt + luma(150))

#layout(space => for q in d.questions {
  let content(t) = if q.quran { text(font: ("Scheherazade New", "IBM Plex Sans Arabic"), size: 14.5pt, shown(t)) } else { shown(t) }
  let body = {
    grid(columns: (2.4em, 1fr), row-gutter: 0.85em, [*#q.number.*], content(q.text),
      ..q.options.map(o => ([#o.letter)], content(o.text))).flatten())
    v(0.85em, weak: true)
    grid(columns: (auto, 1fr), column-gutter: 0.4em, [*#d.correct #q.answer.letter)*], content(q.answer.text))
  }
  // 4.8: a question stays on one page. One that is higher than a page must break, or its end would be cut off
  let high = q.long and measure(block(width: space.width, body)).height > space.height
  block(breakable: high, width: 100%, above: 1.8em, below: 1.8em, body)
})
