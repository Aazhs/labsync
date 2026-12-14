'use client';

// Faculty Studio workspace route (B2.1). Teacher-only; the workspace itself is
// loaded on the client only, since the canvas needs the browser.

import { use } from 'react';
import dynamic from 'next/dynamic';
import { useTeacherGate } from '@/components/studio/ui';

const TeachingWorkspace = dynamic(() => import('@/components/studio/TeachingWorkspace'), {
  ssr: false,
  loading: () => (
    <div className="st-loading" role="status" style={{ position: 'fixed' }}>
      <div className="st-spinner" />
    </div>
  ),
});

export default function StudioBoardPage({ params }: PageProps<'/studio/[boardId]'>) {
  const { boardId } = use(params);
  const teacher = useTeacherGate(`/studio/${boardId}`);
  if (!teacher) {
    return (
      <div className="st-loading" role="status" style={{ position: 'fixed' }}>
        <div className="st-spinner" />
      </div>
    );
  }
  return <TeachingWorkspace key={boardId} boardId={boardId} teacher={teacher} />;
}
