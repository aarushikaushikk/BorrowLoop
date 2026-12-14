import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { ReactElement } from "react";
import { CloseOpenRequestButton } from "@/app/(app)/c/[communityId]/search/close-open-request-button";
import { OpenRequestForm } from "@/app/(app)/c/[communityId]/search/open-request-form";
import { communityPathFor, itemPathFor } from "@/lib/auth/routes";
import { formatDateRange, fromDbDate, todayUtc, toDbDate, type CalendarDate } from "@/lib/dates/calendar-date";
import { ITEM_CATEGORY_LABELS, ITEM_CONDITION_LABELS } from "@/lib/items/labels";
import { QUERY_MAX, parseSearchInput, type SearchField, type SearchInput } from "@/lib/validation/search";
import { getCommunityAccess } from "@/server/auth/community-access";
import { listOpenRequests, type OpenRequestView } from "@/server/dal/open-requests";
import { searchItems } from "@/server/dal/search";
import { expandTerms } from "@/server/domain/search/expand-terms";
import { parseSearchQuery, type QueryDateError } from "@/server/domain/search/parse-query";
import { rankMatches, type RankedMatch } from "@/server/domain/search/rank";
import { buildReason } from "@/server/domain/search/reason";
import type { SearchRange } from "@/server/domain/search/types";

const DATE_ERROR_MESSAGES: Record<QueryDateError, string> = {
  past: "That date has already passed. Search for today or a later date.",
  end_before_start: "The end date must be on or after the start date.",
};

const inputClass =
  "w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 aria-invalid:border-red-600 dark:border-white/20 dark:bg-zinc-900 dark:text-zinc-100";
const buttonClass =
  "h-10 self-start rounded-full bg-emerald-700 px-5 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700";
const linkClass =
  "font-medium text-emerald-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:text-emerald-400";

/**
 * - `none`: nothing searched yet.
 * - `invalid`: the search params or the dates in the text were refused; nothing was read.
 * - `results`: the ranked matches, each with its reason line.
 */
type SearchOutcome =
  | { kind: "none" }
  | { kind: "invalid"; fieldErrors: Partial<Record<SearchField, string>>; dateError: string | null }
  | {
      kind: "results";
      query: SearchInput;
      range: SearchRange | null;
      matches: { match: RankedMatch; reason: string }[];
    };

/**
 * Runs one search for `user` in the authorized community: parse the text,
 * widen it with synonyms, read the candidates (scoped in the query), rank
 * them and build a reason per match. Dates from the form override any in the
 * text.
 */
async function runSearch(
  user: { id: string },
  communityId: string,
  query: SearchInput,
  today: CalendarDate,
): Promise<SearchOutcome> {
  const parsed = parseSearchQuery(query.q, today);
  let range: SearchRange | null;
  if (query.startDate && query.endDate) {
    range = { startDate: query.startDate, endDate: query.endDate };
  } else if (parsed.dateError) {
    return { kind: "invalid", fieldErrors: {}, dateError: DATE_ERROR_MESSAGES[parsed.dateError] };
  } else {
    range = parsed.range;
  }

  const expanded = expandTerms(parsed.terms);
  const candidates = await searchItems(user, {
    communityId,
    words: expanded.searchWords,
    categories: expanded.categories,
    range: range ? { startDate: toDbDate(range.startDate), endDate: toDbDate(range.endDate) } : null,
  });
  const matches = rankMatches(candidates, expanded).map((match) => ({ match, reason: buildReason(match, range) }));
  return { kind: "results", query, range, matches };
}

/** A search param as a single string, for refilling the form. */
function single(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

/**
 * The member-only part of /c/[communityId]/search (US-4 #10).
 *
 * 1. `getCommunityAccess` resolves the user from the session (or redirects to
 *    sign-in), validates the route params, and checks membership. Anything
 *    but "allow" renders not-found, before anything is read.
 * 2. The search params are validated with Zod. The search runs for the
 *    session user and the validated community only.
 * 3. With no match, the member can post an open request, filled in from the
 *    search. The community's open requests are listed below.
 *
 * The search form is a GET form, so a search is a shareable URL and needs no
 * Server Action. All user text renders as plain text. Per-user data on every
 * request (no "use cache"), so it must sit inside `<Suspense>`.
 */
export async function SearchContent({
  params,
  searchParams,
}: {
  params: Promise<unknown>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement> {
  // Request time only: the session check (Auth.js) generates random values,
  // which Cache Components doesn't allow during prerendering.
  await connection();
  const routeParams = await params;
  const { user, access } = await getCommunityAccess({
    params: routeParams,
    level: "member",
    callbackPath: communityPathFor(routeParams, "/search"),
  });
  if (access.decision !== "allow") {
    notFound();
  }

  const now = new Date();
  const today = todayUtc(now);
  const raw = await searchParams;
  const input = parseSearchInput({ q: raw.q, startDate: raw.startDate, endDate: raw.endDate }, today);

  let outcome: SearchOutcome;
  if (!input.ok) {
    outcome = { kind: "invalid", fieldErrors: input.fieldErrors, dateError: null };
  } else if (input.value === null) {
    outcome = { kind: "none" };
  } else {
    outcome = await runSearch({ id: user.id }, access.communityId, input.value, today);
  }
  const openRequests = await listOpenRequests({ id: user.id }, access.communityId, now);
  const fieldErrors = outcome.kind === "invalid" ? outcome.fieldErrors : {};

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Find something to borrow</h1>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          Describe what you need in your own words, for example &ldquo;something to hang shelves this Saturday&rdquo;.
        </p>
      </header>

      <form method="get" role="search" className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <label htmlFor="search-q" className="text-sm font-medium">
            What do you need?
          </label>
          <input
            id="search-q"
            type="search"
            name="q"
            defaultValue={single(raw.q)}
            maxLength={QUERY_MAX}
            aria-invalid={fieldErrors.q ? true : undefined}
            aria-describedby={fieldErrors.q ? "search-q-error" : undefined}
            className={inputClass}
          />
          {fieldErrors.q ? (
            <p id="search-q-error" className="text-sm text-red-700 dark:text-red-400">
              {fieldErrors.q}
            </p>
          ) : null}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <DateInput
            id="search-start"
            name="startDate"
            label="From (optional)"
            value={single(raw.startDate)}
            min={today}
            error={fieldErrors.startDate}
          />
          <DateInput
            id="search-end"
            name="endDate"
            label="To (optional)"
            value={single(raw.endDate)}
            min={today}
            error={fieldErrors.endDate}
          />
        </div>
        <button type="submit" className={buttonClass}>
          Search
        </button>
      </form>

      {outcome.kind === "invalid" && outcome.dateError ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {outcome.dateError}
        </p>
      ) : null}

      {outcome.kind === "results" ? <Results communityId={access.communityId} outcome={outcome} /> : null}

      <section aria-labelledby="wanted-heading" className="flex flex-col gap-4">
        <h2 id="wanted-heading" className="text-lg font-semibold">
          Wanted in this community
        </h2>
        {openRequests.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">No open requests right now.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {openRequests.map((request) => (
              <OpenRequestCard key={request.id} communityId={access.communityId} request={request} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Results({
  communityId,
  outcome,
}: {
  communityId: string;
  outcome: Extract<SearchOutcome, { kind: "results" }>;
}): ReactElement {
  if (outcome.matches.length === 0) {
    return (
      <section
        aria-labelledby="results-heading"
        className="flex flex-col gap-4 rounded-2xl border border-dashed border-black/15 p-6 dark:border-white/20"
      >
        <h2 id="results-heading" className="text-lg font-semibold">
          Nothing matched
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Post an open request and the other members of this community will see what you&apos;re looking for.
        </p>
        <OpenRequestForm
          communityId={communityId}
          defaultDescription={outcome.query.q}
          startDate={outcome.range?.startDate ?? null}
          endDate={outcome.range?.endDate ?? null}
        />
      </section>
    );
  }

  return (
    <section aria-labelledby="results-heading" className="flex flex-col gap-4">
      <h2 id="results-heading" className="text-lg font-semibold">
        {outcome.matches.length === 1 ? "1 match" : `${outcome.matches.length} matches`}
      </h2>
      <ul className="flex flex-col gap-3">
        {outcome.matches.map(({ match, reason }) => (
          <li
            key={match.item.id}
            className="flex flex-col gap-1 rounded-2xl border border-black/10 bg-white p-5 shadow-sm dark:border-white/15 dark:bg-zinc-900"
          >
            <Link href={itemPathFor({ communityId, itemId: match.item.id })} className={linkClass}>
              {match.item.title}
            </Link>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              {ITEM_CATEGORY_LABELS[match.item.category]} · {ITEM_CONDITION_LABELS[match.item.condition]}
            </p>
            <p className="text-sm text-zinc-700 dark:text-zinc-300">{reason}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function OpenRequestCard({ communityId, request }: { communityId: string; request: OpenRequestView }): ReactElement {
  return (
    <li className="flex flex-col gap-2 rounded-2xl border border-black/10 bg-white p-5 shadow-sm dark:border-white/15 dark:bg-zinc-900">
      <p className="whitespace-pre-line text-sm">
        {request.requesterName ?? "A member"} is looking for: {request.description}
      </p>
      {request.startDate && request.endDate ? (
        <p className="text-xs text-zinc-600 dark:text-zinc-400">
          {formatDateRange(fromDbDate(request.startDate), fromDbDate(request.endDate))}
        </p>
      ) : null}
      {request.mine ? <CloseOpenRequestButton communityId={communityId} openRequestId={request.id} /> : null}
    </li>
  );
}

function DateInput({
  id,
  name,
  label,
  value,
  min,
  error,
}: {
  id: string;
  name: "startDate" | "endDate";
  label: string;
  value: string;
  min: string;
  error: string | undefined;
}): ReactElement {
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        type="date"
        name={name}
        defaultValue={value}
        min={min}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className={inputClass}
      />
      {error ? (
        <p id={errorId} className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}
