import type { Translate } from '../shared/l10n';

/**
 * Diagrams whose items can be linked to headings: the arrows of a sequence diagram, the nodes of a flowchart,
 * the entities of an ER diagram, the states of a state diagram and the parts of a wireframe (src/markdown/wireframe.ts),
 * which are also linked to the rows of item tables.
 */
export type DiagramKind = MermaidKind | 'wireframe';

/** The diagrams written in mermaid, where `%% @link-headings` and `%% @ref` are written. */
export type MermaidKind = 'sequence' | 'flowchart' | 'er' | 'state';

/** The texts about the links of a kind of diagram, which name its items: arrows, nodes, entities, states or parts. */
export interface LinkWording {
  markerNotTopLevel: string;
  refNotFound: (heading: string) => string;
  /** Tooltip of a step heading no item is linked to. */
  unlinkedHeadingTitle: string;
  /** Mark of a step heading no item is linked to. */
  unlinkedHeadingMark: string;
  nothingLinked: string;
  unlinkedItem: (label: string) => string;
  unlinkedHeading: (heading: string) => string;
}

/** `LinkWording` of a mermaid diagram, with the texts about its directives (`%% @ref`) for the editor. */
export interface DiagramWording extends LinkWording {
  refWithoutMarker: string;
  /** Quick fix of a step heading no item is linked to. */
  linkItemFix: (label: string) => string;
  /** Completion details of the headings of `%% @ref`. */
  linkedCandidate: string;
  unlinkedCandidate: string;
  /** Completion documentation of the directives. */
  markerDoc: string;
  refDoc: string;
  refPairDoc?: string;
  refPairWithoutCall?: (heading: string) => string;
  refPairWithoutReturn?: (heading: string) => string;
}

export function diagramWording(kind: MermaidKind, t: Translate): DiagramWording;
export function diagramWording(kind: DiagramKind, t: Translate): LinkWording;
export function diagramWording(kind: DiagramKind, t: Translate): DiagramWording | LinkWording {
  switch (kind) {
    case 'wireframe':
      return {
        markerNotTopLevel: t('link-headings is ignored for a wireframe inside a list or blockquote.'),
        refNotFound: (heading) => t('data-ref target heading "{0}" was not found after the wireframe.', heading),
        unlinkedHeadingTitle: t('No part of the wireframe is linked to this heading.'),
        unlinkedHeadingMark: t('no part'),
        nothingLinked: t(
          'No part of the wireframe is linked to a heading or a row. Number the headings after it like its parts (data-item), or give the item table their numbers with "item=<column>".',
        ),
        unlinkedItem: (label) =>
          t('Part {0} of the wireframe is not linked to any heading or row. Add a heading numbered {0} after the wireframe, or a row with {0} in the column of "item=".', label),
        unlinkedHeading: (heading) => t('No part of the wireframe is linked to heading "{0}".', heading),
      };
    case 'sequence':
      return {
        refWithoutMarker: t('@ref is ignored because the sequence diagram has no "%% @link-headings" marker.'),
        markerNotTopLevel: t('@link-headings is ignored for a sequence diagram inside a list or blockquote.'),
        refNotFound: (heading) => t('@ref target heading "{0}" was not found after the sequence diagram.', heading),
        unlinkedHeadingTitle: t('No arrow in the sequence diagram is linked to this heading.'),
        unlinkedHeadingMark: t('no arrow'),
        nothingLinked: t('No arrow in the sequence diagram is linked to a heading. Write the steps as headings after the diagram, with the same text as the arrows.'),
        unlinkedItem: (label) =>
          t('Arrow "{0}" is not linked to any heading. Add a heading with the same text after the diagram, or write "%% @ref <heading>" above the arrow.', label),
        unlinkedHeading: (heading) => t('No arrow in the sequence diagram is linked to heading "{0}".', heading),
        linkItemFix: (label) => t('Link arrow "{0}" to this heading with @ref', label),
        linkedCandidate: t('Already linked to an arrow'),
        unlinkedCandidate: t('No arrow linked yet'),
        markerDoc: t('Show this sequence diagram side by side with the step headings after it.'),
        refDoc: t('Link the next arrow to a heading.'),
        refPairDoc: t('Link the next arrow and the first arrow back after it (with the participants swapped) to a heading.'),
        refPairWithoutCall: (heading) => t('@ref-pair "{0}" has no following arrow in the sequence diagram.', heading),
        refPairWithoutReturn: (heading) => t('@ref-pair "{0}" has no arrow back (with the participants swapped) after its arrow in the sequence diagram.', heading),
      };
    case 'flowchart':
      return {
        refWithoutMarker: t('@ref is ignored because the flowchart has no "%% @link-headings" marker.'),
        markerNotTopLevel: t('@link-headings is ignored for a flowchart inside a list or blockquote.'),
        refNotFound: (heading) => t('@ref target heading "{0}" was not found after the flowchart.', heading),
        unlinkedHeadingTitle: t('No node in the flowchart is linked to this heading.'),
        unlinkedHeadingMark: t('no node'),
        nothingLinked: t('No node in the flowchart is linked to a heading. Write the steps as headings after the diagram, with the same text as the nodes.'),
        unlinkedItem: (label) =>
          t('Node "{0}" is not linked to any heading. Add a heading with the same text after the diagram, or write "%% @ref <heading>" above the node.', label),
        unlinkedHeading: (heading) => t('No node in the flowchart is linked to heading "{0}".', heading),
        linkItemFix: (label) => t('Link node "{0}" to this heading with @ref', label),
        linkedCandidate: t('Already linked to a node'),
        unlinkedCandidate: t('No node linked yet'),
        markerDoc: t('Show this flowchart with the step headings after it and link its nodes to them (side by side, or below a horizontal flowchart).'),
        refDoc: t('Link the node defined on the next line to a heading.'),
      };
    case 'er':
      return {
        refWithoutMarker: t('@ref is ignored because the ER diagram has no "%% @link-headings" marker.'),
        markerNotTopLevel: t('@link-headings is ignored for an ER diagram inside a list or blockquote.'),
        refNotFound: (heading) => t('@ref target heading "{0}" was not found after the ER diagram.', heading),
        unlinkedHeadingTitle: t('No entity in the ER diagram is linked to this heading.'),
        unlinkedHeadingMark: t('no entity'),
        nothingLinked: t('No entity in the ER diagram is linked to a heading. Write a heading for each entity after the diagram, with the same text as the entity.'),
        unlinkedItem: (label) =>
          t('Entity "{0}" is not linked to any heading. Add a heading with the same text after the diagram, or write "%% @ref <heading>" above the entity.', label),
        unlinkedHeading: (heading) => t('No entity in the ER diagram is linked to heading "{0}".', heading),
        linkItemFix: (label) => t('Link entity "{0}" to this heading with @ref', label),
        linkedCandidate: t('Already linked to an entity'),
        unlinkedCandidate: t('No entity linked yet'),
        markerDoc: t('Show this ER diagram with the headings after it and link its entities to them (side by side, or below a horizontal diagram).'),
        refDoc: t('Link the entity defined on the next line to a heading.'),
      };
    case 'state':
      return {
        refWithoutMarker: t('@ref is ignored because the state diagram has no "%% @link-headings" marker.'),
        markerNotTopLevel: t('@link-headings is ignored for a state diagram inside a list or blockquote.'),
        refNotFound: (heading) => t('@ref target heading "{0}" was not found after the state diagram.', heading),
        unlinkedHeadingTitle: t('No state in the state diagram is linked to this heading.'),
        unlinkedHeadingMark: t('no state'),
        nothingLinked: t('No state in the state diagram is linked to a heading. Write a heading for each state after the diagram, with the same text as the state.'),
        unlinkedItem: (label) =>
          t('State "{0}" is not linked to any heading. Add a heading with the same text after the diagram, or write "%% @ref <heading>" above the state.', label),
        unlinkedHeading: (heading) => t('No state in the state diagram is linked to heading "{0}".', heading),
        linkItemFix: (label) => t('Link state "{0}" to this heading with @ref', label),
        linkedCandidate: t('Already linked to a state'),
        unlinkedCandidate: t('No state linked yet'),
        markerDoc: t('Show this state diagram with the headings after it and link its states to them (side by side, or below a horizontal diagram).'),
        refDoc: t('Link the state defined on the next line to a heading.'),
      };
  }
}

/** The texts about the rows of the item tables linked to the parts of a wireframe. */
export function rowWording(t: Translate): { title: string; mark: string; unlinked: (item: string) => string } {
  return {
    title: t('No part of the wireframe has the number of this row.'),
    mark: t('no part'),
    unlinked: (item) => t('No part of the wireframe has the number {0} of this row.', item),
  };
}

/** The texts about the notes of a sequence diagram that label places of it and jump to them (`%% @anchor`, `%% @goto`). */
export function noteJumpWording(t: Translate): {
  withoutMarker: string;
  strayAnchor: string;
  strayGoto: string;
  gotoOnLabel: string;
  duplicateAnchor: (name: string) => string;
  gotoNotFound: (name: string) => string;
  gotoAmbiguous: (name: string) => string;
  anchorDoc: string;
  gotoDoc: string;
  gotoTitle: string;
  backTitle: string;
} {
  return {
    withoutMarker: t('@anchor and @goto are ignored because the sequence diagram has no "%% @link-headings" marker.'),
    strayAnchor: t('@anchor is ignored because the next line is not a note or a section of a block with a condition (alt, else, …).'),
    strayGoto: t('@goto is ignored because the next line is not a note.'),
    gotoOnLabel: t('@goto is ignored because @anchor makes the note a label. A note is a label or a jump, not both.'),
    duplicateAnchor: (name) => t('Label "{0}" is already defined in the sequence diagram.', name),
    gotoNotFound: (name) => t('@goto target label "{0}" was not found in the sequence diagrams of the document.', name),
    gotoAmbiguous: (name) =>
      t('@goto target label "{0}" is defined in more than one other sequence diagram. Name the label to jump to uniquely with @anchor.', name),
    anchorDoc: t('Make the next note (or section of a block) a label that notes can jump to.'),
    gotoDoc: t('Make the next note jump to a label of this or another sequence diagram of the document.'),
    // `{0}` is filled in by the webview.
    gotoTitle: t('Go to {0}'),
    backTitle: t('Back to the note you jumped from'),
  };
}

/** The name of a kind of mermaid diagram, which a tab of its group shows when the diagram has no title. */
export function diagramKindName(kind: MermaidKind, t: Translate): string {
  switch (kind) {
    case 'sequence':
      return t('Sequence diagram');
    case 'flowchart':
      return t('Flowchart');
    case 'er':
      return t('ER diagram');
    case 'state':
      return t('State diagram');
  }
}

/**
 * The texts about the step headings of the diagrams written one right after the other, laid out with the same overview
 * in tabs: a heading no item of any of them is linked to.
 */
export function groupWording(t: Translate): Pick<LinkWording, 'unlinkedHeadingTitle' | 'unlinkedHeadingMark' | 'unlinkedHeading'> {
  return {
    unlinkedHeadingTitle: t('No item of the diagrams in the tabs is linked to this heading.'),
    unlinkedHeadingMark: t('not in diagrams'),
    unlinkedHeading: (heading) => t('No item of the diagrams in the tabs is linked to heading "{0}".', heading),
  };
}
