#let ink = rgb("#182d41")
#let muted = rgb("#465f70")
#let teal = rgb("#0d6570")
#let line = rgb("#c9d7de")
#let pale = rgb("#ebf4f5")
#let review = rgb("#f7f1e8")

#let document(number, name, strap, body) = {
  set std.document(title: name, author: "CardioVision AI evidence audit")
  set page(
    paper: "a4", margin: (left: 19mm, right: 19mm, top: 20mm, bottom: 19mm),
    header: context {
      text(size: 8.3pt, weight: "semibold", fill: teal)[CARDIOVISION AI]
      h(1fr)
      text(size: 8.3pt, fill: muted)[SCIENTIFIC EVIDENCE  /  #number]
      linebreak()
      std.line(length: 100%, stroke: 0.65pt + line)
    },
    footer: context {
      std.line(length: 100%, stroke: 0.65pt + line)
      linebreak()
      text(size: 8.1pt, fill: muted)[Technical audit • 10 December 2026]
      h(1fr)
      text(size: 8.1pt, fill: muted)[#number / #counter(page).display("1")]
    },
  )
  set text(font: "Avenir Next", size: 11pt, fill: ink, lang: "en")
  set par(leading: 0.64em, spacing: 0.9em)
  set heading(numbering: none)
  show heading.where(level: 1): set text(fill: ink, size: 18pt, weight: "bold")
  show heading.where(level: 2): set text(fill: teal, size: 13pt, weight: "semibold")
  show figure.caption: set text(size: 9.5pt, fill: muted)
  show link: set text(fill: teal)
  v(8pt)
  text(size: 28pt, weight: "bold", name)
  v(4pt)
  text(size: 11pt, fill: teal, weight: "semibold", strap)
  v(9pt)
  body
}

#let src(body) = block(above: 6pt, below: 10pt, text(size: 9pt, fill: muted, body))
#let banner(body, caution: false) = block(
  width: 100%, fill: if caution { review } else { pale }, inset: (x: 11pt, y: 9pt),
  stroke: (left: 2pt + teal), breakable: false, body,
)
#let tbl(cols, heads, rows) = {
  set text(size: 9.5pt)
  set par(leading: 0.52em, spacing: 0.35em)
  table(
    columns: cols, align: left + horizon, inset: (x: 6pt, y: 5pt),
    stroke: (x, y) => (bottom: 0.55pt + line),
    fill: (x, y) => if y == 0 { pale } else if calc.odd(y) { white } else { rgb("#f5f8f9") },
    table.header(..heads.map(hd => table.cell(text(fill: teal, weight: "bold", hd)))),
    ..rows.flatten()
  )
}
#let tab(n, title, cols, heads, rows, evidence: none) = block(
  width: 100%, breakable: false, above: 9pt, below: 9pt,
  text(size: 10pt, weight: "semibold")[Table #n. #title] + v(4pt) +
  tbl(cols, heads, rows) + if evidence != none { v(3pt) + src(evidence) },
)
#let fig(n, title, art, evidence) = block(
  width: 100%, breakable: false, above: 8pt, below: 10pt,
  art + v(4pt) + text(size: 10pt, weight: "semibold")[Figure #n. #title] +
  v(2pt) + src(evidence),
)
#let card(title, info, fill: pale) = block(width: 100%, fill: fill, inset: 9pt,
  stroke: 0.6pt + line, breakable: false,
  text(size: 11pt, weight: "bold", fill: teal, title) + v(3pt) + text(size: 9.4pt, info),
)
#let flow(body) = align(center, text(size: 10pt, fill: teal, weight: "semibold", body))
