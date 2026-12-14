import { notFound } from 'next/navigation';
import EngineSandbox from '@/components/studio/canvas/EngineSandbox';

// TEMPORARY: Person A's engine sandbox. Development only; remove once /studio hosts the canvas.
export default function StudioSandboxPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <EngineSandbox />;
}
