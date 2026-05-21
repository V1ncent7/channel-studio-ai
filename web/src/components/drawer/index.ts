/**
 * Drawer module barrel — SplitDrawer + 4 tab components + a single
 * factory that wires the drawer to the active entry/job stores.
 *
 * `mountDrawerHost` is the boot-time hook from `main.ts`: it takes a
 * container element, subscribes to `$drawer + $entries + $jobs`, and
 * constructs/destroys the SplitDrawer instance + the active tab in
 * response to store changes.
 *
 * NB: the assembly logic in `mountDrawerHost` is the only place where
 * "entry + job + ComplianceDelta → header / left / tab props" is
 * materialised. The tab components themselves are pure.
 */

export {SplitDrawer, mountSplitDrawer} from "./SplitDrawer";
export type {
  SplitDrawerProps,
  SplitDrawerHeader,
  SplitDrawerTabSpec,
  SplitDrawerTabChangeDetail,
  SplitDrawerSceneJumpDetail
} from "./SplitDrawer";

export {OverviewTab} from "./tabs/OverviewTab";
export type {OverviewTabProps} from "./tabs/OverviewTab";

export {ComplianceTab} from "./tabs/ComplianceTab";
export type {ComplianceTabProps, ComplianceTabCounts} from "./tabs/ComplianceTab";

export {AssetsTab} from "./tabs/AssetsTab";
export type {AssetsTabProps, AssetsTabModel, AssetSceneItem} from "./tabs/AssetsTab";

export {PublishTab} from "./tabs/PublishTab";
export type {PublishTabProps, PublishTabFields} from "./tabs/PublishTab";

export {mountDrawerHost} from "./mount";
