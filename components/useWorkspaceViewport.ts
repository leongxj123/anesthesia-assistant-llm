'use client';

import { useEffect } from 'react';

/** 软键盘改变可视区域时保持输入区可达。缩放时仍允许浏览器自然平移。 */
export function useWorkspaceViewport() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const fit = () => {
      if (viewport.scale !== 1) return;
      root.style.setProperty('--app-height', viewport.height + 'px');
      root.style.setProperty('--app-top', viewport.offsetTop + 'px');
      root.toggleAttribute('data-compact-height', viewport.height < 510);
    };
    fit();
    viewport.addEventListener('resize', fit);
    viewport.addEventListener('scroll', fit);
    return () => {
      viewport.removeEventListener('resize', fit);
      viewport.removeEventListener('scroll', fit);
      root.style.removeProperty('--app-height');
      root.style.removeProperty('--app-top');
      root.removeAttribute('data-compact-height');
    };
  }, []);
}
