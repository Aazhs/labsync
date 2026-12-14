import type { Metadata } from 'next';
import '@/components/studio/studio.css';

export const metadata: Metadata = {
  title: 'Faculty Studio — LabSync',
  description: 'A digital teaching board for LabSync instructors: handwriting, code, diagrams and equations.',
};

export default function StudioLayout({ children }: LayoutProps<'/studio'>) {
  return <div className="studio">{children}</div>;
}
