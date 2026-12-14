'use client';

import { useEffect, useState } from 'react';
import { Image as KonvaImage, Rect } from 'react-konva';
import { equationImage } from '@/lib/studio/equationImages';
import type { EquationObject } from '@/lib/studio/model';

/** An equation, drawn from its stored MathJax SVG (decoded once and cached). */
export default function EquationBody({ equation }: { equation: EquationObject }) {
  const entry = equationImage(equation);
  const [loaded, setLoaded] = useState<HTMLImageElement | null>(entry.img.complete ? entry.img : null);
  useEffect(() => {
    let live = true;
    entry.ready.then((img) => live && setLoaded(img));
    return () => {
      live = false;
    };
  }, [entry]);
  const img = loaded === entry.img || entry.img.complete ? entry.img : null;
  return (
    <>
      {/* Transparent box so the whole equation is easy to see when selected. */}
      <Rect width={equation.width} height={equation.height} fill="rgba(0,0,0,0)" listening={false} />
      {img && <KonvaImage image={img} width={equation.width} height={equation.height} listening={false} />}
    </>
  );
}
