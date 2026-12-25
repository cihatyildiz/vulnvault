import Link from 'next/link';
import { Archive, ShieldAlert } from 'lucide-react';
import { getProjectBoard, type ProjectCard as ProjectCardData } from '@/lib/services/assessments';
import { countOverdueRetention } from '@/lib/services/retention';
import { NewProjectDialog } from '@/components/new-project-dialog';
import { ProjectCard } from '@/components/project-card';

export const dynamic = 'force-dynamic';

/**
 * The dashboard: one card per project, split into active and archived tabs.
 *
 * Deliberately not a portfolio roll-up. An earlier version led with severity counts across
 * every project, which averaged away the only thing that matters — which *particular*
 * engagement needs attention today.
 */
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { view } = await searchParams;
  const showArchived = view === 'archived';

  const [board, overdueRetention] = await Promise.all([
    getProjectBoard({ archived: showArchived }),
    countOverdueRetention(),
  ]);

  return (
    <div className="mx-auto max-w-[1600px] space-y-5 px-6 py-8">
      {/* Visually redundant next to the tabs, but the page needs a top-level heading. */}
      <h1 className="sr-only">Security assessment projects</h1>

      {overdueRetention > 0 && (
        <Link
          href="/retention"
          className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 hover:bg-red-100"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" />
          <span>
            <strong>
              {overdueRetention} project{overdueRetention === 1 ? '' : 's'}
            </strong>{' '}
            {overdueRetention === 1 ? 'is' : 'are'} past the contractual retention date and
            still hold client data. Review on the Retention page.
          </span>
        </Link>
      )}

      <div className="flex flex-wrap items-center gap-1 border-b">
        {/* Tabs are links, so the view survives a refresh and can be bookmarked.
            The primary action sits outside the tablist — a tablist may only contain tabs. */}
        <div className="flex items-center gap-1" role="tablist">
        <Link
          href="/"
          role="tab"
          aria-selected={!showArchived}
          className={`-mb-px border-b-2 px-3 py-2 text-sm ${
            showArchived
              ? 'border-transparent text-muted-foreground hover:text-foreground'
              : 'border-primary font-medium'
          }`}
        >
          Active ({board.activeCount})
        </Link>
        <Link
          href="/?view=archived"
          role="tab"
          aria-selected={showArchived}
          className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm ${
            showArchived
              ? 'border-primary font-medium'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Archive className="size-3.5" />
          Archived ({board.archivedCount})
        </Link>
        </div>
        <div className="ml-auto pb-1.5">
          <NewProjectDialog />
        </div>
      </div>

      {board.cards.length === 0 ? (
        <p className="rounded-lg border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
          {showArchived
            ? 'Nothing archived yet. Archive a project once its report has been delivered and there is nothing further to record.'
            : 'No active projects. Use New security review above, or run npm run db:seed for sample data.'}
        </p>
      ) : (
        <CardGrid cards={board.cards} />
      )}
    </div>
  );
}

function CardGrid({ cards }: { cards: ProjectCardData[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {cards.map((card) => (
        <ProjectCard key={card.assessment.id} card={card} />
      ))}
    </div>
  );
}
