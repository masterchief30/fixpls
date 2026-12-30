"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { sortInitiatives, sortProjects } from "@/lib/planning";
import type { DocumentInfo } from "@/lib/types";
import { EditableTitle, MarkdownEditor } from "./editable";
import { DocumentIcon, InitiativeIcon, ProjectIcon } from "./planning-icons";
import {
  ConfirmDialog,
  DocumentRow,
  PageHeader,
  PlanningEmpty,
  PrimaryButton,
  PropAction,
  SubscribeButton,
  usePlanningPickers,
  type PlanningNav,
} from "./planning-ui";
import { PageMenu } from "./projects";
import { toast } from "./toaster";
import { useTracker, useTrackerActions } from "./tracker-provider";
import type { DocumentBody } from "./use-planning";

export function DocumentsPage({ nav }: { nav: PlanningNav }) {
  const data = useTracker();
  const { createDocument } = useTrackerActions();
  const documents = data.documents.slice().sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  const create = async () => {
    const created = await createDocument({ project_id: null, initiative_id: null });
    if (created) nav.openDocument(created.id, true);
  };

  const newButton = (
    <PrimaryButton onClick={() => void create()}>
      <Plus className="size-3.5" /> New document
    </PrimaryButton>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader crumbs={[{ label: "Documents" }]} onOpenSidebar={nav.openSidebar}>
        {newButton}
      </PageHeader>
      {documents.length === 0 ? (
        <PlanningEmpty
          icon={<DocumentIcon className="size-5" />}
          title="No documents yet"
          text="Write specs, plans and notes in Markdown. A document can stand alone, or belong to a project or an initiative."
        >
          {newButton}
        </PlanningEmpty>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto pb-20 sm:px-3">
          {documents.map((document) => (
            <DocumentRow
              key={document.id}
              document={document}
              place={<PlaceLabel document={document} />}
              onOpen={() => nav.openDocument(document.id)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function usePlace(document: DocumentInfo) {
  const data = useTracker();
  const project = document.project_id ? data.projectById.get(document.project_id) : undefined;
  const initiative = document.initiative_id ? data.initiativeById.get(document.initiative_id) : undefined;
  return { project, initiative };
}

function PlaceLabel({ document }: { document: DocumentInfo }) {
  const { project, initiative } = usePlace(document);
  const name = project?.name ?? initiative?.name;
  if (!name) return null;
  return (
    <span className="hidden max-w-56 min-w-0 items-center gap-1.5 text-[12px] text-fg-subtle sm:flex">
      {project ? <ProjectIcon className="size-3" /> : <InitiativeIcon className="size-3" />}
      <span className="truncate">{name}</span>
    </span>
  );
}

export function DocumentPage({ document, isNew, nav }: { document: DocumentInfo; isNew: boolean; nav: PlanningNav }) {
  const data = useTracker();
  const { updateDocument, deleteDocument } = useTrackerActions();
  const { openPicker } = usePlanningPickers();
  const { project, initiative } = usePlace(document);
  const [deleting, setDeleting] = useState(false);
  const canDelete = data.isAdmin || document.created_by === data.currentUser.id;

  const pickPlace = (anchor: HTMLElement) =>
    openPicker({
      anchor,
      placeholder: "Move to…",
      shortcuts: false,
      width: 300,
      selected: [project ? `project:${project.id}` : initiative ? `initiative:${initiative.id}` : "workspace"],
      options: [
        { value: "workspace", label: "Workspace", keywords: "none", icon: <DocumentIcon className="text-fg-muted" /> },
        ...sortProjects(data.projects).map((p) => ({
          value: `project:${p.id}`,
          label: p.name,
          detail: "Project",
          icon: <ProjectIcon className="text-fg-muted" />,
        })),
        ...sortInitiatives(data.initiatives).map((i) => ({
          value: `initiative:${i.id}`,
          label: i.name,
          detail: "Initiative",
          icon: <InitiativeIcon className="text-fg-muted" />,
        })),
      ],
      onSelect: (value) => {
        const [kind, id] = value.split(":");
        void updateDocument(document.id, {
          project_id: kind === "project" ? id : null,
          initiative_id: kind === "initiative" ? id : null,
        });
      },
    });

  const crumbs = project
    ? [{ label: "Projects", onClick: nav.openProjects }, { label: project.name, onClick: () => nav.openProject(project.id) }]
    : initiative
      ? [
          { label: "Initiatives", onClick: nav.openInitiatives },
          { label: initiative.name, onClick: () => nav.openInitiative(initiative.id) },
        ]
      : [{ label: "Documents", onClick: nav.openDocuments }];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader crumbs={[...crumbs, { label: document.title }]} onOpenSidebar={nav.openSidebar}>
        <SubscribeButton kind="document" id={document.id} />
        <PageMenu
          label="Document actions"
          id={document.id}
          query={`document=${document.id}`}
          name={document.title}
          deleteLabel={canDelete ? "Delete document" : null}
          onDelete={() => setDeleting(true)}
        />
      </PageHeader>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[760px] px-4 pt-6 pb-24 sm:px-8 lg:pt-10">
          <EditableTitle
            title={document.title}
            label="Document title"
            autoFocus={isNew}
            onSave={(title) => void updateDocument(document.id, { title })}
          />
          <div className="mt-1 flex flex-wrap items-center gap-x-4 text-[12.5px] text-fg-subtle">
            <PropAction muted onClick={pickPlace}>
              {project ? <ProjectIcon /> : initiative ? <InitiativeIcon /> : <DocumentIcon />}
              <span className="truncate">{project?.name ?? initiative?.name ?? "Add to a project or initiative"}</span>
            </PropAction>
            <span suppressHydrationWarning>
              Edited {document.updated_by && `by ${data.personLabel(document.updated_by)} `}· {new Date(document.updated_at).toLocaleString()}
            </span>
          </div>
          <DocumentContent document={document} nav={nav} />
        </div>
      </main>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${document.title}?`}
        text="This permanently deletes the document and everything written in it."
        action="Delete document"
        onConfirm={async () => {
          if (!(await deleteDocument(document.id))) return;
          toast(`Deleted ${document.title}`);
          if (project) nav.openProject(project.id);
          else if (initiative) nav.openInitiative(initiative.id);
          else nav.openDocuments();
        }}
      />
    </div>
  );
}

async function copyDraft(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied your text");
  } catch {
    toast.error("Couldn't copy to clipboard");
  }
}

/**
 * The document's text. Every save names the version it started from, so two people editing at
 * once can't silently overwrite each other: the later one is shown both texts and chooses.
 */
function DocumentContent({ document, nav }: { document: DocumentInfo; nav: PlanningNav }) {
  const { id, version } = document;
  const { loadDocument, saveDocument } = useTrackerActions();
  const [body, setBody] = useState<DocumentBody | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  /** Text that couldn't be saved because a newer version exists. */
  const [mine, setMine] = useState<string | null>(null);
  const savedVersion = useRef(0);
  const saving = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const loaded = await loadDocument(id);
    if (!mounted.current || saving.current > 0) return;
    if (loaded) {
      savedVersion.current = loaded.version;
      setBody(loaded);
    }
    setFailed(!loaded);
  }, [id, loadDocument]);

  // Loads the text at first, and again when someone else saved a newer version. While the
  // editor is open the text stays as it is; saving then finds the newer version.
  useEffect(() => {
    if (editing || saving.current > 0 || version <= savedVersion.current) return;
    void Promise.resolve().then(load);
  }, [version, editing, load]);

  const store = async (content: string): Promise<boolean> => {
    const result = await saveDocument(id, content, savedVersion.current);
    if (result === "saved") {
      savedVersion.current += 1;
      return true;
    }
    const latest = await loadDocument(id);
    if (latest) {
      savedVersion.current = latest.version;
      if (mounted.current) setBody(latest);
    }
    if (result === "error" && mounted.current) return false;
    if (mounted.current) setMine(content);
    else {
      toast(`${document.title} wasn't saved`, {
        tone: "error",
        description: result === "conflict" ? "Someone saved a newer version while you were editing." : undefined,
        action: { label: "Copy your text", onClick: () => void copyDraft(content) },
      });
    }
    return true;
  };

  // One save at a time, so ticking two checkboxes quickly doesn't conflict with itself.
  const save = (content: string) => {
    saving.current += 1;
    setBody((current) => (current ? { ...current, content } : current));
    const result = queue.current.then(() => store(content)).finally(() => {
      saving.current -= 1;
    });
    queue.current = result.catch(() => undefined);
    return result;
  };

  if (!body) {
    return (
      <div className="mt-6 text-[13px] text-fg-subtle">
        {failed ? (
          <button type="button" onClick={() => void load()} className="text-fg-muted underline underline-offset-2 hover:text-fg">
            Couldn&apos;t load the text. Try again
          </button>
        ) : (
          "Loading…"
        )}
      </div>
    );
  }

  return (
    <>
      {mine !== null && (
        <div role="alert" className="mt-5 rounded-lg border border-[#f2994a]/40 bg-[#f2994a]/[0.08] px-3 py-2.5 text-[13px] text-fg">
          <p>Someone saved a newer version while you were editing, so your text wasn&apos;t saved. Theirs is shown below.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <BannerButton
              onClick={() => {
                const text = mine;
                setMine(null);
                void save(text).then((ok) => {
                  if (!ok && mounted.current) setMine(text);
                });
              }}
            >
              Replace with mine
            </BannerButton>
            <BannerButton onClick={() => void copyDraft(mine)}>Copy mine</BannerButton>
            <BannerButton onClick={() => setMine(null)}>Keep theirs</BannerButton>
          </div>
        </div>
      )}
      <MarkdownEditor
        source={body.content}
        label="Document text"
        placeholder="Write something… Headings, lists, checklists and issue keys all work."
        onOpenIssue={nav.openIssue}
        onSave={save}
        onEditingChange={setEditing}
        className="mt-5 min-h-[40vh]"
      />
    </>
  );
}

function BannerButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-7 rounded-md border border-line-strong px-2.5 text-[12.5px] font-medium text-fg hover:bg-fg-strong/[0.05]"
    >
      {children}
    </button>
  );
}
