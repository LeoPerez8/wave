import { folderBranches, ICON, MOTION_MS, type FolderBranch, type FolderListing } from "@wave/core";
import IconFolder from "@tabler/icons-react-native/IconFolder";
import IconFolderMinus from "@tabler/icons-react-native/IconFolderMinus";
import IconMinus from "@tabler/icons-react-native/IconMinus";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import {
  createAnimatedComponent,
  useAnimatedProps,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { Line, Path, type PathProps } from "react-native-svg";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { DisclosureChevron } from "@/components/DisclosureChevron";
import { IconButton } from "@/components/IconButton";
import { SettingsRow } from "@/components/SettingsRow";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import type { MusicFolderLabel } from "@/library/musicFolderGroups";
import { promptForExcludedFolder } from "@/library/promptForExcludedFolder";
import { includeMusicFolder } from "@/library/runtime";
import { useLocalisation } from "@/localisation/localisation";
import { motionDuration, timingConfig } from "@/motion/motionDuration";
import { MotionPresence } from "@/motion/MotionPresence";
import { MotionRow, MotionRows } from "@/motion/MotionRow";
import { MotionSlot } from "@/motion/MotionSlot";
import { Press } from "@/motion/Press";
import { WaveNative } from "@/native/waveNative";
import { showError } from "@/overlay/alert";
import { useThemeColor } from "@/theme/useThemeColor";

const AnimatedPath = createAnimatedComponent(Path);

/** How many folders of a level each part shows. */
const PART = 30;
/** How far a level sits in from the folder it is in. Deep down it narrows, to leave room for names. */
const INDENT = CELL * 3.5;
const DEEP_INDENT = CELL * 2;
const DEEP = 5;
/** The trunk goes down from the middle of its folder's glyph. */
const TRUNK = ICON.small.size / 2;
const STROKE = 1.8;
/** The bend from the trunk to a branch. */
const BEND = CELL;
/** A branch is drawn this tall and cut at its row's top: large text makes a row taller. */
const REACH = CELL * 40;

/** Whether this APK can list what is inside a folder. */
export const canListFolders = (): boolean => WaveNative.subfolders !== undefined;

/** What is inside [folder], read once it is on screen. */
const useSubfolders = (folder: string): FolderListing => {
  const [read, setRead] = useState<{ folder: string; listing: FolderListing } | null>(null);
  useEffect(() => {
    let gone = false;
    const show = (listing: FolderListing) => {
      if (!gone) setRead({ folder, listing });
    };
    WaveNative.subfolders?.(folder).then(
      (names) => show(names ?? "unreadable"),
      () => show("unreadable"),
    );
    return () => {
      gone = true;
    };
  }, [folder]);
  if (!canListFolders()) return "unlisted";
  return read?.folder === folder ? read.listing : "reading";
};

type TreeProps = {
  /** The music folder's exclusions. */
  excluded: readonly string[];
  /** Every music folder. */
  roots: readonly string[];
  labelFor: (path: string) => MusicFolderLabel;
  scanning: boolean;
};

/**
 * The folders inside [folder], a branch each (Core's `folderBranches`). Mount it only while its
 * folder is open: it reads that one level, after the tap has been drawn.
 */
export function FolderTree({
  folder,
  depth = 1,
  ...tree
}: TreeProps & { folder: string; depth?: number }) {
  const { strings } = useLocalisation();
  const listing = useSubfolders(folder);
  const [shown, setShown] = useState(PART);
  const { excluded, roots } = tree;
  const { branches, more, note } = folderBranches({ folder, listing, excluded, roots, shown });
  const indent = depth > DEEP ? DEEP_INDENT : INDENT;
  return (
    <MotionRows>
      {branches.map((branch) => (
        <MotionRow key={branch.path}>
          <Branch branch={branch} folder={folder} indent={indent} depth={depth} {...tree} />
        </MotionRow>
      ))}
      {more !== null && (
        <MotionRow key="more">
          <Bough indent={indent} out>
            <View className="items-start justify-center" style={{ minHeight: grid.row }}>
              <TextButton
                label={strings.settings.moreFolders(more.folders)}
                onPress={() => setShown((last) => last + PART)}
              />
              {more.out > 0 && (
                <Text variant="footnote" tone="secondary">
                  {strings.settings.excludedFolderCount(more.out)}
                </Text>
              )}
            </View>
          </Bough>
        </MotionRow>
      )}
      {note !== null && (
        <MotionRow key="note">
          <Text
            variant="footnote"
            tone="secondary"
            style={{ paddingLeft: indent, paddingVertical: CELL }}
          >
            {note === "empty"
              ? strings.settings.noFoldersInside
              : strings.settings.couldntReadThisFolder}
          </Text>
        </MotionRow>
      )}
    </MotionRows>
  );
}

/** One subfolder: opens its own level while it's in the Library, and its button changes that. */
function Branch({
  branch: { path, name, out, outInside, trunk },
  folder,
  indent,
  depth,
  ...tree
}: TreeProps & { branch: FolderBranch; folder: string; indent: number; depth: number }) {
  const { strings } = useLocalisation();
  const secondary = useThemeColor("secondary");
  const [wanted, setWanted] = useState(false);
  const lists = canListFolders();
  const opens = lists && !out;
  const open = opens && wanted;
  const { labelFor, scanning } = tree;
  const { location, actionName } = labelFor(path);
  const state = out ? strings.settings.excluded : strings.settings.included;
  // One listed out of its own level says where it is.
  const place = path === `${folder}/${name}` ? null : location;
  const line = open || outInside === 0 ? place : strings.settings.excludedFolderCount(outInside);
  const change = () => {
    if (out)
      includeMusicFolder(path).catch((error: unknown) =>
        showError(strings.settings.couldntIncludeTheFolder, error),
      );
    else void promptForExcludedFolder(path);
  };
  const Folder = out ? IconFolderMinus : IconFolder;
  return (
    <View>
      {trunk !== null && <Trunk full={trunk === "full"} />}
      <Bough indent={indent} out={out}>
        <View className="flex-row items-center">
          <Press
            className="flex-1 justify-center"
            style={{ minHeight: grid.row }}
            accessibilityRole={opens ? "button" : "text"}
            accessibilityLabel={[name, line, state].filter(Boolean).join(", ")}
            accessibilityState={opens ? { expanded: open } : undefined}
            haptic="selection"
            disabled={!opens}
            onPress={() => setWanted(!open)}
          >
            <SettingsRow
              padding={CELL}
              gap={CELL * 1.5}
              label={name}
              line={line}
              value={state}
              animateValue
              dimmed={out}
              leading={
                <Folder size={ICON.small.size} color={secondary} strokeWidth={ICON.small.stroke} />
              }
              trailing={
                lists ? (
                  <View style={{ width: CELL * 2.5 }}>
                    <MotionPresence shown={opens} fades>
                      <DisclosureChevron expanded={open} color={secondary} />
                    </MotionPresence>
                  </View>
                ) : undefined
              }
            />
          </Press>
          <IconButton
            icon={out ? IconPlus : IconMinus}
            label={
              out
                ? `${strings.settings.stopExcluding} ${actionName}`
                : strings.settings.excludeNamed(actionName)
            }
            disabled={scanning}
            onPress={change}
          />
        </View>
        <Hairline />
      </Bough>
      <View style={{ paddingLeft: indent }}>
        <MotionSlot>{open && <FolderTree folder={path} depth={depth + 1} {...tree} />}</MotionSlot>
      </View>
    </View>
  );
}

/** A row on the trunk: [children] at the end of the branch that comes to their middle. */
function Bough({ indent, out, children }: { indent: number; out: boolean; children: ReactNode }) {
  // Its branch moves only once it has changed: a level mounts dozens of them.
  const [first] = useState(out);
  const [changed, setChanged] = useState(false);
  if (!changed && out !== first) setChanged(true);
  return (
    <View style={{ paddingLeft: indent }}>
      <View
        pointerEvents="none"
        style={{ position: "absolute", left: 0, top: 0, width: indent, height: "50%" }}
        className="overflow-hidden"
      >
        <View style={{ position: "absolute", left: 0, bottom: 0 }}>
          {changed ? (
            <ChangingArm indent={indent} out={out} from={first} />
          ) : (
            <Arm indent={indent} out={out} />
          )}
        </View>
      </View>
      {children}
    </View>
  );
}

const armPath = (indent: number): string => {
  const y = REACH - STROKE / 2;
  return `M${TRUNK} 0V${y - BEND}Q${TRUNK} ${y} ${TRUNK + BEND} ${y}H${indent - CELL / 2}`;
};

function Arm({ indent, out, children }: { indent: number; out: boolean; children?: ReactNode }) {
  const [foreground, tertiary] = useThemeColor(["foreground", "tertiary"]);
  return (
    <Svg width={indent} height={REACH}>
      <Path
        d={armPath(indent)}
        fill="none"
        strokeLinecap="round"
        strokeWidth={STROKE}
        stroke={out || children !== undefined ? tertiary : foreground}
        {...((out || children !== undefined) && { strokeDasharray: DASH })}
      />
      {children}
    </Svg>
  );
}

const DASH = [1, 5];

/** A branch that fills from the trunk as its folder joins the Library, and empties as it leaves. */
function ChangingArm({ indent, out, from }: { indent: number; out: boolean; from: boolean }) {
  const foreground = useThemeColor("foreground");
  const filled = useSharedValue(from ? 0 : 1);
  useEffect(() => {
    filled.set(withTiming(out ? 0 : 1, timingConfig(motionDuration(MOTION_MS.branchFill))));
  }, [filled, out]);
  // What fills is what shows of it in a row of the usual height: down from its top, and across.
  const length = grid.row / 2 + indent;
  const animatedProps = useAnimatedProps<PathProps>(() => ({
    strokeDashoffset: length * (1 - filled.get()),
    opacity: Math.min(1, filled.get() * 8),
  }));
  return (
    <Arm indent={indent} out={out}>
      <AnimatedPath
        d={armPath(indent)}
        fill="none"
        strokeWidth={STROKE}
        stroke={foreground}
        strokeDasharray={[REACH + indent, REACH + indent]}
        animatedProps={animatedProps}
      />
    </Arm>
  );
}

/** The trunk beside a folder and all that is open in it, on to the next one. */
function Trunk({ full }: { full: boolean }) {
  const tertiary = useThemeColor("tertiary");
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: TRUNK - STROKE / 2,
        top: 0,
        bottom: 0,
        width: STROKE,
      }}
    >
      <Svg width={STROKE} height="100%">
        <Line
          x1={STROKE / 2}
          x2={STROKE / 2}
          y1={0}
          y2="100%"
          stroke={tertiary}
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={DASH}
        />
      </Svg>
      <MotionPresence shown={full} fades className="bg-foreground" style={StyleSheet.absoluteFill}>
        {null}
      </MotionPresence>
    </View>
  );
}
