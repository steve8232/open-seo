import { createFileRoute, notFound } from "@tanstack/react-router";
import { z } from "zod";
import {
  LINK_BUILDING_TABS,
  LinkBuildingPage,
} from "@/client/features/link-building/LinkBuildingPage";
import { pageHead } from "@/client/lib/pageHead";
import { isLinkBuildingClientMode } from "@/lib/auth-mode";
import { LINK_TARGET_STATUSES } from "@/types/schemas/link-building";

// The open tab and status filter, so a refresh or a pasted link shows the
// same targets.
const linkBuildingSearchSchema = z.object({
  tab: z.enum(LINK_BUILDING_TABS).optional().catch(undefined),
  status: z.enum(LINK_TARGET_STATUSES).optional().catch(undefined),
});

export const Route = createFileRoute("/_app/p/$projectId/link-building")({
  head: () => pageHead("Link building"),
  validateSearch: linkBuildingSearchSchema,
  beforeLoad: () => {
    if (!isLinkBuildingClientMode()) throw notFound();
  },
  component: LinkBuildingRoute,
});

function LinkBuildingRoute() {
  const { projectId } = Route.useParams();
  const { tab = "all", status } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <LinkBuildingPage
      // Another project starts with nothing selected and no dialog open.
      key={projectId}
      projectId={projectId}
      tab={tab}
      status={status}
      onView={(view) =>
        void navigate({
          search: {
            tab: view.tab === "all" ? undefined : view.tab,
            status: view.status,
          },
          replace: true,
        })
      }
    />
  );
}
