'use client';

// Bottom page bar (B2.2, B6.2): page tabs with thumbnails, add, duplicate, rename,
// delete, and reorder by dragging (or Move left/right from the page menu).

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, CopyPlus, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Page, RenderPage } from '@/lib/studio/model';

const THUMB_SCALE = 0.06;
const THUMB_DELAY_MS = 700;

/** Small preview, redrawn shortly after a page stops changing. */
function Thumbnail({ page, renderPage }: { page: Page; renderPage: RenderPage }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      renderPage(page, { scale: THUMB_SCALE })
        .then((c) => !cancelled && setSrc(c.toDataURL('image/png')))
        .catch(() => {});
    }, src ? THUMB_DELAY_MS : 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // Only the page's content matters; src is read for the first-draw shortcut.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page.objects, page.background, renderPage]);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img className="st-thumb" src={src} alt="" /> : <span className="st-thumb" aria-hidden="true" />;
}

export interface PageNavigatorProps {
  pages: Page[];
  activePageId: string;
  renderPage: RenderPage;
  onSelect: (pageId: string) => void;
  onAdd: () => void;
  onDuplicate: (pageId: string) => void;
  onDelete: (pageId: string) => void;
  onRename: (pageId: string, title: string) => void;
  onMove: (from: number, to: number) => void;
}

export default function PageNavigator(p: PageNavigatorProps) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [menu, setMenu] = useState<{ pageId: string; x: number; y: number } | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dropAt, setDropAt] = useState<{ index: number; after: boolean } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const activeIndex = p.pages.findIndex((pg) => pg.id === p.activePageId);

  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector('button')?.focus();
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e instanceof MouseEvent && menuRef.current?.contains(e.target as Node)) return;
      setMenu(null);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [menu]);

  // Keep the active tab in view.
  useEffect(() => {
    document.querySelector('.st-tab[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [p.activePageId]);

  const startRename = (page: Page) => {
    setMenu(null);
    setDraft(page.title);
    setRenaming(page.id);
  };
  const finishRename = () => {
    if (renaming && draft.trim()) p.onRename(renaming, draft);
    setRenaming(null);
  };
  const openMenu = (pageId: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setMenu({ pageId, x: Math.min(r.left, window.innerWidth - 220), y: r.top });
  };
  const menuPage = menu ? p.pages.find((pg) => pg.id === menu.pageId) : null;
  const menuIndex = menuPage ? p.pages.indexOf(menuPage) : -1;

  return (
    <footer className="st-pagebar">
      <button
        className="btn-icon" aria-label="Previous page" data-tip="Previous page (PageUp)" data-tip-side="top"
        disabled={activeIndex <= 0} onClick={() => p.onSelect(p.pages[activeIndex - 1].id)}
      >
        <ChevronLeft size={16} />
      </button>
      <div className="st-tabs" role="tablist" aria-label="Pages">
        {p.pages.map((page, i) => {
          const dropClass = dropAt?.index === i && dragFrom !== null && dragFrom !== i ? (dropAt.after ? ' drop-after' : ' drop-before') : '';
          return renaming === page.id ? (
            <div key={page.id} className="st-tab" aria-current={page.id === p.activePageId ? 'page' : undefined}>
              <input
                className="st-input st-tab-input"
                aria-label="Page name"
                value={draft}
                maxLength={80}
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={finishRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') finishRename();
                  if (e.key === 'Escape') setRenaming(null);
                }}
              />
            </div>
          ) : (
            <button
              key={page.id}
              role="tab"
              aria-selected={page.id === p.activePageId}
              aria-current={page.id === p.activePageId ? 'page' : undefined}
              className={`st-tab${dragFrom === i ? ' dragging' : ''}${dropClass}`}
              draggable
              data-tip={`${page.title} · double-click to rename, drag to reorder`}
              data-tip-side="top"
              onClick={() => p.onSelect(page.id)}
              onDoubleClick={() => startRename(page)}
              onContextMenu={(e) => {
                e.preventDefault();
                openMenu(page.id, e.currentTarget);
              }}
              onDragStart={(e) => {
                setDragFrom(i);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', page.id);
              }}
              onDragOver={(e) => {
                if (dragFrom === null) return;
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                setDropAt({ index: i, after: e.clientX > r.left + r.width / 2 });
              }}
              onDragLeave={() => setDropAt((d) => (d?.index === i ? null : d))}
              onDrop={(e) => {
                e.preventDefault();
                if (dragFrom !== null && dropAt) {
                  let to = dropAt.index + (dropAt.after ? 1 : 0);
                  if (dragFrom < to) to -= 1;
                  if (to !== dragFrom) p.onMove(dragFrom, to);
                }
                setDragFrom(null);
                setDropAt(null);
              }}
              onDragEnd={() => {
                setDragFrom(null);
                setDropAt(null);
              }}
            >
              <Thumbnail page={page} renderPage={p.renderPage} />
              <span className="st-tab-title">{i + 1}. {page.title}</span>
            </button>
          );
        })}
      </div>
      <button
        className="btn-icon" aria-label="Next page" data-tip="Next page (PageDown)" data-tip-side="top"
        disabled={activeIndex >= p.pages.length - 1} onClick={() => p.onSelect(p.pages[activeIndex + 1].id)}
      >
        <ChevronRight size={16} />
      </button>
      <span className="st-page-count" aria-live="polite">Page {activeIndex + 1} of {p.pages.length}</span>
      <button className="btn-icon" aria-label="Page options" data-tip="Page options" data-tip-side="top"
        onClick={(e) => openMenu(p.activePageId, e.currentTarget)}>
        <MoreHorizontal size={16} />
      </button>
      <button className="btn btn-secondary" onClick={() => p.onDuplicate(p.activePageId)} data-tip="Duplicate this page" data-tip-side="top">
        <CopyPlus size={14} /> <span className="st-hide-narrow">Duplicate</span>
      </button>
      <button className="btn btn-primary" onClick={p.onAdd} data-tip="Add a page after this one" data-tip-side="top">
        <Plus size={14} /> Page
      </button>

      {menu && menuPage && (
        <div
          ref={menuRef}
          className="st-menu"
          role="menu"
          aria-label={`Options for ${menuPage.title}`}
          style={{ left: menu.x, bottom: window.innerHeight - menu.y + 6, position: 'fixed' }}
        >
          <button role="menuitem" onClick={() => startRename(menuPage)}><Pencil size={14} /> Rename</button>
          <button role="menuitem" onClick={() => { setMenu(null); p.onDuplicate(menuPage.id); }}><Copy size={14} /> Duplicate</button>
          <button role="menuitem" disabled={menuIndex <= 0} onClick={() => { setMenu(null); p.onMove(menuIndex, menuIndex - 1); }}>
            <ChevronLeft size={14} /> Move left
          </button>
          <button role="menuitem" disabled={menuIndex >= p.pages.length - 1} onClick={() => { setMenu(null); p.onMove(menuIndex, menuIndex + 1); }}>
            <ChevronRight size={14} /> Move right
          </button>
          <hr />
          <button role="menuitem" className="danger" disabled={p.pages.length <= 1} onClick={() => { setMenu(null); p.onDelete(menuPage.id); }}>
            <Trash2 size={14} /> Delete page
          </button>
        </div>
      )}
    </footer>
  );
}
