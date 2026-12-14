import type { Command } from './model';

/** The command that undoes `cmd`. */
export function invertCommand(cmd: Command): Command {
  switch (cmd.kind) {
    case 'add':
      return { kind: 'remove', pageId: cmd.pageId, objects: cmd.objects };
    case 'remove':
      return { kind: 'add', pageId: cmd.pageId, objects: cmd.objects };
    case 'update':
      return { kind: 'update', pageId: cmd.pageId, before: cmd.after, after: cmd.before };
    case 'batch':
      return { kind: 'batch', pageId: cmd.pageId, commands: [...cmd.commands].reverse().map(invertCommand) };
  }
}

/** True when a command changes nothing (e.g. an empty batch), so it isn't worth an undo step. */
export function isEmptyCommand(cmd: Command): boolean {
  switch (cmd.kind) {
    case 'add':
    case 'remove':
      return cmd.objects.length === 0;
    case 'update':
      return cmd.after.length === 0;
    case 'batch':
      return cmd.commands.every(isEmptyCommand);
  }
}

export const HISTORY_LIMIT = 200;

/** Undo and redo stacks, kept separately for each page. */
export class HistoryManager {
  private undoStacks = new Map<string, Command[]>();
  private redoStacks = new Map<string, Command[]>();

  constructor(private readonly limit = HISTORY_LIMIT) {}

  private stack(map: Map<string, Command[]>, pageId: string): Command[] {
    let s = map.get(pageId);
    if (!s) map.set(pageId, (s = []));
    return s;
  }

  /** Records a new user action. Clears that page's redo stack. */
  record(cmd: Command): void {
    if (isEmptyCommand(cmd)) return;
    const undo = this.stack(this.undoStacks, cmd.pageId);
    undo.push(cmd);
    if (undo.length > this.limit) undo.splice(0, undo.length - this.limit);
    this.redoStacks.delete(cmd.pageId);
  }

  /** Returns the command to apply to undo the last action on a page, or null. */
  undo(pageId: string): Command | null {
    const cmd = this.undoStacks.get(pageId)?.pop();
    if (!cmd) return null;
    this.stack(this.redoStacks, pageId).push(cmd);
    return invertCommand(cmd);
  }

  /** Returns the command to apply to redo the last undone action on a page, or null. */
  redo(pageId: string): Command | null {
    const cmd = this.redoStacks.get(pageId)?.pop();
    if (!cmd) return null;
    this.stack(this.undoStacks, pageId).push(cmd);
    return cmd;
  }

  canUndo(pageId: string): boolean {
    return (this.undoStacks.get(pageId)?.length ?? 0) > 0;
  }

  canRedo(pageId: string): boolean {
    return (this.redoStacks.get(pageId)?.length ?? 0) > 0;
  }

  clear(): void {
    this.undoStacks.clear();
    this.redoStacks.clear();
  }

  /** Forgets one page's history (the page was deleted). */
  clearPage(pageId: string): void {
    this.undoStacks.delete(pageId);
    this.redoStacks.delete(pageId);
  }
}
