---
name: charts
description: Make clear charts with matplotlib; plt.show() returns them as images.
---

# Charts

- `plt.show()` saves each open figure as a PNG output (`figure-1.png`, …); you can also call `fig.savefig("/mnt/data/outputs/<name>.png", dpi=150, bbox_inches="tight")` for a descriptive name.
- If another step (or a later message) must reference a chart by name, save it with `fig.savefig()` under that exact name in the same run; `plt.show()` names are not predictable, and files from earlier runs live in `/mnt/data/uploads/`, not `outputs/`. Only returned files cross runs — when a file is not where you expect it, list `uploads/` for its real name instead of guessing.
- Chinese and other CJK titles, labels and tick text render out of the box: the sandbox ships Noto Sans CJK SC (which also covers Latin and digits) wired into the font fallback chain, so never set `font.sans-serif` yourself; if you must name a font, use `Noto Sans CJK SC` — never Droid Sans Fallback alone, it has no Latin or digit glyphs.
- A `findfont: Failed to find font weight bold for Droid Sans Fallback` warning on stderr is benign: matplotlib probes the fallback chain's weights, and bold CJK still renders bold (Noto Sans CJK Bold). Never "fix" it by moving text to Droid Sans Fallback — that silently renders bold text at regular weight with no warning.
- seaborn resets that list: after `sns.set()` or `sns.set_theme()` on the full image, re-apply `plt.rcParams['font.sans-serif'] = ['Noto Sans CJK SC']` (or pass it through `set_theme(rc={...})`), otherwise Chinese text loses glyphs again.
- Math in titles and labels uses matplotlib's mathtext (a small LaTeX subset), not full LaTeX: write those strings as raw strings (`r"…$\frac{1}{2}…"`) so every command reaches the renderer with exactly one backslash — a literal `\\tan` in the string or a plain string that warns `invalid escape sequence '\d'` fails at savefig with a parse error far from the offending label; `\frac` and `\dfrac` always need two braced groups (`\frac{1}{2}`, never `\frac12`); mathtext rejects `\surd` — write `\sqrt{2}`.
- Chinese and other CJK characters must stay outside `$…$`: mathtext renders math with its own fontset (`mathtext.fontset`) that ignores the sandbox's font fallback chain, so CJK inside math mode turns into rows of empty boxes and floods warnings like `Font 'default' does not have a glyph for …` without failing the run. Keep prose as plain text and wrap only the math, e.g. `割线斜率 $k=\frac{\Delta y}{\Delta x}$`.
- Use one figure per message point. Give every chart a title, axis labels with units, and a legend when there is more than one series.
- Sort categories by value for bar charts; use a line chart only for ordered data such as time.
- Format large numbers (`matplotlib.ticker.FuncFormatter` or `StrMethodFormatter("{x:,.0f}")`) and rotate long tick labels.
- Keep the data that produced a chart and report its key numbers in the answer; a chart alone is hard to verify.
