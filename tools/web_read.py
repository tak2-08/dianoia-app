"""hermes-local: reads web pages from this PC when no reading service is set up.

The keyless search backend finds pages but cannot open them, so every web_extract failed. The page is fetched here,
through the same client that refuses private addresses at every hop, and its text is taken without any other company
seeing which pages are read.
"""

from __future__ import annotations

import asyncio
import io
import re
from contextvars import ContextVar
from typing import Any

wanted: ContextVar[bool] = ContextVar("hermes_own_web_reader", default=False)

_AGENT = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36")
_MOST = 6_000_000
_PDF_PAGES = 60
_DROP = {"script", "style", "noscript", "template", "svg", "nav", "footer", "aside", "form", "button", "iframe", "select", "dialog", "head"}
_BLOCKS = {"p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "td", "th", "dt", "dd", "figcaption", "caption", "tr"}
_BOX = re.compile(r"(?:^|[\s_-])(?:comments?|sidebar|related|breadcrumbs?|share|sns|advert|banner|cookie|popup|menu|gnb|lnb)(?:$|[\s_-])", re.I)


class OwnReader:
    """The part of a web provider that opens pages."""

    name = "this PC"
    display_name = "This PC"

    def supports_extract(self) -> bool:
        return True

    async def extract(self, urls: list[str], format: str | None = None) -> list[dict[str, Any]]:
        return list(await asyncio.gather(*(_read(url) for url in urls)))


def _entry(url: str, title: str = "", content: str = "", error: str | None = None) -> dict[str, Any]:
    return {"url": url, "title": title, "content": content, "raw_content": content, "error": error}


async def _read(url: str) -> dict[str, Any]:
    from utils.url_safety import create_ssrf_safe_async_client

    try:
        async with create_ssrf_safe_async_client(timeout=20, follow_redirects=True, max_redirects=6) as client, client.stream(
            "GET", url, headers={"User-Agent": _AGENT, "Accept": "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.5",
                                 "Accept-Language": "ko,en;q=0.8"}) as response:
            final = str(response.url)
            if response.status_code >= 400:
                return _entry(final, error=f"The page answered {response.status_code}. Use another source, or a browser tool.")
            kind = response.headers.get("content-type", "").lower()
            body = bytearray()
            async for chunk in response.aiter_bytes():
                body += chunk
                if len(body) > _MOST:
                    if "pdf" in kind:
                        return _entry(final, error="The PDF is too large to read here.")
                    break
            named = response.charset_encoding
        title, text = await asyncio.to_thread(_text_of, bytes(body), kind, named)
    except Exception as exc:
        return _entry(url, error=f"Could not be read: {str(exc)[:160] or type(exc).__name__}")
    return _entry(final, title, text, None if text else "The page has no text without a browser. Use a browser tool.")


def _text_of(body: bytes, kind: str, charset: str | None) -> tuple[str, str]:
    if "pdf" in kind or body[:5] == b"%PDF-":
        return _pdf(body)
    if "html" in kind or body.lstrip()[:1] == b"<":
        return page_text(body, charset)
    if kind.startswith("text/") or "json" in kind or not kind:
        return "", body.decode(_known(charset) or "utf-8", "replace").strip()
    raise ValueError(f"not a page ({kind.split(';')[0]})")


def _known(charset: str | None) -> str | None:
    import codecs

    try:
        # Korean pages that say euc-kr hold cp949 letters.
        name = codecs.lookup(charset or "").name
        return "cp949" if name == "euc_kr" else name
    except LookupError:
        return None


def _pdf(body: bytes) -> tuple[str, str]:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(body))
    pages = [f"[page {n}]\n{(page.extract_text() or '').strip()}" for n, page in enumerate(reader.pages[:_PDF_PAGES], 1)]
    if len(reader.pages) > _PDF_PAGES:
        pages.append(f"[{len(reader.pages) - _PDF_PAGES} more pages not read]")
    return str((reader.metadata or {}).get("/Title") or ""), "\n\n".join(pages)


def page_text(body: bytes, charset: str | None = None) -> tuple[str, str]:
    """(title, the page's own text with # headings and - lists), without menus, scripts and side boxes."""
    from lxml import html

    said = re.search(rb"charset\s*=\s*[\"']?\s*([\w-]+)", body[:4000], re.I)
    encoding = _known(charset) or _known(said[1].decode() if said else None) or "utf-8"
    root = html.document_fromstring(body.decode(encoding, "replace").replace("\x00", "") or "<p></p>",
                                    parser=html.HTMLParser(recover=True, huge_tree=False))
    title = " ".join((root.findtext(".//title") or "").split())
    for node in list(root.iter()):
        if not isinstance(node.tag, str) or node.tag in _DROP or (
                node.tag in {"div", "section", "ul"} and _BOX.search(f"{node.get('class') or ''} {node.get('id') or ''}")):
            if node.getparent() is not None:
                node.drop_tree()
    whole = _lines(root)
    # The article itself when the page marks one that holds a fair part of the words.
    marked = [_lines(node) for node in root.xpath("//article | //main | //*[@role='main'] | //*[@itemprop='articleBody']")[:40]]
    best = max(marked, key=lambda rows: sum(map(len, rows)), default=[])
    rows = best if sum(map(len, best)) >= max(300, sum(map(len, whole)) * 0.3) else whole
    return title, "\n".join(rows)[:400_000]


def _lines(root: Any) -> list[str]:
    rows: list[str] = []
    text: list[str] = []
    mark = ""

    def close() -> None:
        nonlocal mark
        line = " ".join("".join(text).split())
        text.clear()
        if line and (not rows or rows[-1] != mark + line):
            rows.append(mark + line)
        mark = ""

    from lxml import etree

    for event, node in etree.iterwalk(root, events=("start", "end")):
        if not isinstance(node.tag, str):
            if event == "end":
                text.append(node.tail or "")
            continue
        block = node.tag in _BLOCKS or node.tag in {"div", "section", "article", "ul", "ol", "table", "br", "main", "body"}
        if event == "start":
            if node.tag in {"td", "th"}:
                text.append(" | " if text and "".join(text).strip() else "")
            elif block:
                close()
                mark = "#" * int(node.tag[1]) + " " if re.fullmatch(r"h[1-6]", node.tag) else "- " if node.tag == "li" else ""
            text.append(node.text or "")
        else:
            if block and node.tag not in {"td", "th"}:
                close()
            if node is not root:
                text.append(node.tail or "")
    close()
    return rows
