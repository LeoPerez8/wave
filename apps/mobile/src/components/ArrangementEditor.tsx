import { ICON, MOTION_MS, disabledTone } from "@wave/core";
import { useLocalisation } from "@/localisation/localisation";
import IconMinus from "@tabler/icons-react-native/IconMinus";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { ScrollView, View, type AccessibilityActionEvent } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import {
  ReorderHandle,
  useReorderRow,
  useRowReorder,
  type RowReorder,
} from "@/components/RowReorder";
import { Text } from "@/components/Text";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { useReducedMotion } from "@/motion/motionDuration";
import { visibleCellTransition } from "@/motion/visibleCellTransition";
import { TextButton } from "@/components/TextButton";
import { IconButton } from "@/components/IconButton";

const ROW = grid.row;
/** A 48dp target for each of a row's buttons. */
const BUTTON = CELL * 6;
/** An editor's 40dp between sections (Settings' `SECTION_GAP`): the items shown, then the ones that aren't. */
const SECTION_GAP = CELL * 5;

type IconProps = { size?: number; color?: string; strokeWidth?: number };

/** A change made in an arrangement editor (Core's `HomeArrangementEdit`, `TabBarEdit`). */
export type ArrangementEdit<Id> =
  | { readonly remove: Id }
  | { readonly add: Id }
  /** An item dragged from one place among those shown to another (0-based). */
  | { readonly move: { readonly from: number; readonly to: number } };

/** A row's button: add or remove the item. */
function RowButton({
  icon: Icon,
  label,
  onPress,
  disabled = false,
}: {
  icon: ComponentType<IconProps>;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <IconButton
      icon={Icon}
      iconSize={ICON.settings.size}
      strokeWidth={ICON.settings.stroke}
      size={BUTTON}
      label={label}
      disabled={disabled}
      disabledTone={disabledTone("glyph")}
      onPress={onPress}
    />
  );
}

/**
 * An item's title, and under it [detail] when there is one ("Needs YT
 * Music"). Large text wraps them and the row grows to fit.
 */
function RowLabel({ title, detail = null }: { title: string; detail?: string | null }) {
  return (
    <View className="flex-1" style={{ paddingVertical: CELL / 2 }}>
      <Text variant="body">{title}</Text>
      {detail !== null && (
        <Text variant="footnote" tone="secondary">
          {detail}
        </Text>
      )}
    </View>
  );
}

/**
 * A row's line: at least a row tall (its hairline included), taller where
 * large text or a wrapping title needs it.
 */
const ROW_BOX = { minHeight: ROW } as const;
/** The row's content fills it above the hairline, centred. */
const ROW_LINE = { flexGrow: 1 } as const;

/**
 * Where an editor's items show, with the preposition each button's label
 * takes, which Portuguese contracts ("do Início", "à barra de abas").
 */
export interface ArrangementPlace {
  readonly from: string;
  readonly to: string;
}

/**
 * A row the owner can't drag, above or below those they can: Home on the tab
 * bar (nothing to press), or Search, whose pill stays at the end (a button
 * takes it off when [onRemove] is given).
 */
export function FixedRow({
  title,
  place,
  onRemove,
  divider,
}: {
  title: string;
  /** Where the item sits, for the remove button's label: "from the tab bar". */
  place: ArrangementPlace;
  onRemove?: () => void;
  divider: boolean;
}) {
  const { strings } = useLocalisation();
  return (
    <View style={ROW_BOX}>
      <View className="flex-row items-center" style={ROW_LINE}>
        <RowLabel title={title} />
        {onRemove !== undefined && (
          <View style={{ marginRight: -CELL * 1.5 }}>
            <RowButton
              icon={IconMinus}
              label={strings.arrangement.remove(title, place.from)}
              onPress={onRemove}
            />
          </View>
        )}
      </View>
      {divider && <Hairline />}
    </View>
  );
}

/** How the editor's rows move as one is added or removed; nothing under Remove animations. */
interface RowMotion {
  readonly layout?: typeof visibleCellTransition | undefined;
  readonly entering?: typeof enterContent | undefined;
  readonly exiting?: typeof leaveContent | undefined;
}
const STILL: RowMotion = {};
const MOVING: RowMotion = {
  layout: visibleCellTransition,
  entering: enterContent,
  exiting: leaveContent,
};
/** While a row is dragged, and as it lands, the drag places the rows: only what comes or goes fades. */
const DRAGGING: RowMotion = { entering: enterContent, exiting: leaveContent };

const useRowMotion = (dragging: boolean): RowMotion => {
  const reduced = useReducedMotion();
  const [placing, setPlacing] = useState(dragging);
  if (dragging && !placing) setPlacing(true);
  useEffect(() => {
    if (dragging || !placing) return;
    // The new order is on screen by then.
    const timer = setTimeout(() => setPlacing(false), MOTION_MS.tap);
    return () => clearTimeout(timer);
  }, [dragging, placing]);
  return reduced ? STILL : placing ? DRAGGING : MOVING;
};

type ShownRowProps<Id> = {
  motion: RowMotion;
  id: Id;
  title: string;
  detail: string | null;
  place: ArrangementPlace;
  index: number;
  count: number;
  /** Draw a hairline under the last row too (a fixed row follows). */
  divideLast: boolean;
  reorder: RowReorder<Id>;
  edit: (edit: ArrangementEdit<Id>) => void;
  canRemove?: boolean;
  leading?: ReactNode;
  children?: ReactNode;
};

/**
 * An item shown: its title, a button that takes it off, and a handle to drag
 * it up or down. Screen readers get Move up / Move down / Remove.
 */
function ShownRow<Id>({
  motion,
  id,
  title,
  detail,
  place,
  index,
  count,
  divideLast,
  reorder,
  edit,
  canRemove = true,
  leading,
  children,
}: ShownRowProps<Id>) {
  const { strings } = useLocalisation();
  const { style, underline, handle } = useReorderRow({ id, index, reorder });

  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    const action = event.nativeEvent.actionName;
    if (action === "moveUp") edit({ move: { from: index, to: index - 1 } });
    else if (action === "moveDown") edit({ move: { from: index, to: index + 1 } });
    else if (action === "remove" && canRemove) edit({ remove: id });
  };

  return (
    <Animated.View
      {...motion}
      onLayout={(event) => reorder.measure(id, event.nativeEvent.layout.height)}
      style={[ROW_BOX, style]}
    >
      <View
        accessible
        accessibilityLabel={title}
        accessibilityActions={[
          ...(index > 0 ? [{ name: "moveUp", label: strings.arrangement.moveUp }] : []),
          ...(index < count - 1 ? [{ name: "moveDown", label: strings.arrangement.moveDown }] : []),
          ...(canRemove
            ? [{ name: "remove", label: strings.arrangement.removeAction(place.from) }]
            : []),
        ]}
        onAccessibilityAction={onAccessibilityAction}
        className="flex-row items-center"
        style={ROW_LINE}
      >
        {leading}
        <RowLabel title={title} detail={detail} />
        {canRemove && (
          <RowButton
            icon={IconMinus}
            label={strings.arrangement.remove(title, place.from)}
            onPress={() => edit({ remove: id })}
          />
        )}
        <ReorderHandle gesture={handle} />
      </View>
      {children}
      {(divideLast || index < count - 1) && (
        <Animated.View style={underline}>
          <Hairline />
        </Animated.View>
      )}
    </Animated.View>
  );
}

/** An item not shown, with a button that adds it (off while nothing more fits). */
function HiddenRow<Id>({
  motion,
  id,
  title,
  detail,
  place,
  divider,
  canAdd,
  edit,
  leading,
}: {
  motion: RowMotion;
  id: Id;
  title: string;
  detail: string | null;
  place: ArrangementPlace;
  divider: boolean;
  canAdd: boolean;
  edit: (edit: ArrangementEdit<Id>) => void;
  leading?: ReactNode;
}) {
  const { strings } = useLocalisation();
  return (
    <Animated.View {...motion} style={ROW_BOX}>
      <View className="flex-row items-center" style={ROW_LINE}>
        {leading}
        <RowLabel title={title} detail={detail} />
        <View style={{ marginRight: -CELL * 1.5 }}>
          <RowButton
            icon={IconPlus}
            label={strings.arrangement.add(title, place.to)}
            disabled={!canAdd}
            onPress={() => edit({ add: id })}
          />
        </View>
      </View>
      {divider && <Hairline />}
    </Animated.View>
  );
}

export type ArrangementEditorProps<Id extends string> = {
  /** The items shown that can be dragged, in order. */
  shown: readonly Id[];
  /** The items not shown, in the order they're offered. */
  hidden: readonly Id[];
  title: (id: Id) => string;
  /** A line under an item's title, or null for none: what it needs that's off. */
  detail?: (id: Id) => string | null;
  /** Something before an item's title, a person's photo; none by default. */
  leading?: (id: Id) => ReactNode;
  /** Where the items show, for buttons' labels: "from Home", "to the tab bar". */
  place: ArrangementPlace;
  /** The heading over the items not shown, e.g. "Not on Home". */
  hiddenHeading: string;
  edit: (edit: ArrangementEdit<Id>) => void;
  /** Whether another item fits; while it doesn't, the add buttons are off. */
  canAdd?: boolean;
  canRemove?: boolean | ((id: Id) => boolean);
  /** Content grouped with its parent row; it moves with that row. */
  renderNested?: (id: Id, dragging: (value: boolean) => void) => ReactNode;
  /** Rows only, inside an existing editor's ScrollView. */
  inline?: boolean;
  onDraggingChange?: (dragging: boolean) => void;
  /** A fixed row above the shown items (`FixedRow`). */
  first?: ReactNode;
  /** A fixed row below them (`FixedRow`). */
  last?: ReactNode;
  /** A line under the lists, e.g. what can't be changed. */
  note?: string;
  /**
   * The card's Done, which hands the arrangement back. Without it the editor
   * is a Settings page's content: it fills the page, within the page's
   * margins, and the caller saves each `edit` as it comes.
   */
  onDone?: (() => void) | undefined;
};

/** A Settings page's room around its content (`SettingsPageScreen`'s). */
const PAGE_CONTENT = { paddingHorizontal: grid.margin, paddingBottom: CELL * 6 } as const;

/**
 * A row's last button hangs 12dp past the row so its glyph lines up with the edge. In a card the
 * list reaches that far too: otherwise it cuts the button's touch area, and a browser scrolls
 * sideways to a pressed one, cutting every title.
 */
const CARD_SCROLL = { marginRight: -CELL * 1.5 } as const;
const CARD_CONTENT = { paddingRight: CELL * 1.5 } as const;

/**
 * An editor for an ordered set of items (Home's sections, the tab bar's
 * tabs), in a card or on a Settings page: the items shown (drag a handle to
 * reorder, a button removes one), then those not shown (a button adds one).
 * The caller keeps the arrangement and applies each `edit`; in a card, Done
 * hands it back. It scrolls, except while a row is dragged.
 */
export function ArrangementEditor<Id extends string>({
  shown,
  hidden,
  title,
  detail = () => null,
  leading,
  place,
  hiddenHeading,
  edit,
  canAdd = true,
  canRemove = true,
  renderNested,
  inline = false,
  onDraggingChange,
  first,
  last,
  note,
  onDone,
}: ArrangementEditorProps<Id>) {
  const { strings } = useLocalisation();
  const reorder = useRowReorder({
    ids: shown,
    rowHeight: ROW,
    move: (from, to) => edit({ move: { from, to } }),
  });
  const [nestedDragging, setNestedDragging] = useState(false);
  useEffect(() => {
    onDraggingChange?.(reorder.dragging);
  }, [onDraggingChange, reorder.dragging]);
  const motion = useRowMotion(reorder.dragging);
  const count = shown.length;
  const empty = count === 0 && first === undefined && last === undefined;

  const rows = (
    <LayoutAnimationConfig skipEntering>
      {first}
      {shown.map((id, index) => (
        <ShownRow
          key={id}
          motion={motion}
          id={id}
          title={title(id)}
          detail={detail(id)}
          place={place}
          index={index}
          count={count}
          divideLast={last !== undefined}
          reorder={reorder}
          edit={edit}
          canRemove={typeof canRemove === "function" ? canRemove(id) : canRemove}
          leading={leading?.(id)}
        >
          {renderNested?.(id, setNestedDragging)}
        </ShownRow>
      ))}
      {last !== undefined && <Animated.View layout={motion.layout}>{last}</Animated.View>}
      {hidden.length > 0 && !inline && (
        // 40dp under the items shown, 8dp over the items it heads.
        <Animated.View
          {...motion}
          style={{ marginTop: empty ? 0 : SECTION_GAP, paddingBottom: CELL }}
        >
          <CatalogLine header>{hiddenHeading}</CatalogLine>
        </Animated.View>
      )}
      <Animated.View layout={motion.layout} style={inline ? { opacity: 0.5 } : undefined}>
        {hidden.map((id, index) => (
          <HiddenRow
            key={id}
            motion={motion}
            id={id}
            title={title(id)}
            detail={detail(id)}
            place={place}
            divider={index < hidden.length - 1}
            canAdd={canAdd}
            edit={edit}
            leading={leading?.(id)}
          />
        ))}
      </Animated.View>
      {note !== undefined && (
        <Animated.View layout={motion.layout}>
          <Text variant="footnote" tone="secondary" className="mt-2">
            {note}
          </Text>
        </Animated.View>
      )}
    </LayoutAnimationConfig>
  );
  if (inline) return rows;
  return (
    <>
      <View style={{ flexShrink: 1 }}>
        <ScrollView
          bounces={false}
          overScrollMode="never"
          scrollEnabled={!reorder.dragging && !nestedDragging}
          style={onDone === undefined ? undefined : CARD_SCROLL}
          contentContainerStyle={onDone === undefined ? PAGE_CONTENT : CARD_CONTENT}
        >
          {rows}
        </ScrollView>
      </View>
      {onDone !== undefined && (
        <View className="flex-row justify-end" style={{ paddingTop: CELL }}>
          <TextButton label={strings.arrangement.done} onPress={onDone} />
        </View>
      )}
    </>
  );
}
