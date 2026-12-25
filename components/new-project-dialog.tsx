'use client';

import { useState } from 'react';
import { FolderPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { NewProjectForm } from '@/components/new-project-form';

/**
 * Project creation in a modal rather than inline on the dashboard: the form is long
 * (grouped scope picker, contacts, reference prefix) and pushed the project list far
 * down the page, when the list is what an assessor actually comes here to read.
 *
 * The dialog is width-capped and scrolls internally, because the scope picker alone is
 * 17 grouped checkboxes and would otherwise overflow a laptop viewport.
 */
export function NewProjectDialog() {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" />}>
        <FolderPlus className="mr-1.5 size-4" />
        New security review
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto p-6 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>New security review</DialogTitle>
          <DialogDescription>
            Select every discipline this engagement covers. Findings are limited to the
            scope chosen here, and each discipline records its own attributes.
          </DialogDescription>
        </DialogHeader>
        {/* Closes before navigating so the dialog does not linger over the new page. */}
        <NewProjectForm onCreated={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
