import {
  SpaceSwitcher,
  type SpaceSwitcherProps,
} from "@/components/default/sidebar/rail/space-switcher";
import { CreateSpace, type CreateSpaceProps } from "@/components/default/sidebar/rail/create-space";
import {
  ExploreSpaces,
  type ExploreSpacesProps,
} from "@/components/default/sidebar/rail/explore-spaces";
import type { ComponentType } from "react";

export interface RailProps {
  navigation?: SpaceSwitcherProps | undefined;
  joinedSpaceIds?: readonly string[] | undefined;
  onSpaceAdded?: ((id: string) => void) | undefined;
  components?: {
    SpaceSwitcher?: ComponentType<SpaceSwitcherProps>;
    CreateSpace?: ComponentType<CreateSpaceProps>;
    ExploreSpaces?: ComponentType<ExploreSpacesProps>;
  };
}

export function Rail({
  navigation,
  joinedSpaceIds = [],
  onSpaceAdded,
  components: {
    SpaceSwitcher: Switcher = SpaceSwitcher,
    CreateSpace: Create = CreateSpace,
    ExploreSpaces: Explore = ExploreSpaces,
  } = {},
}: RailProps) {
  return (
    <div className="messenger-rail">
      {navigation && <Switcher {...navigation} />}
      {onSpaceAdded && (
        <div className="flex shrink-0 flex-col items-center gap-1 border-t pt-2">
          <Explore joinedSpaceIds={joinedSpaceIds} onSelect={onSpaceAdded} />
          <Create onCreated={onSpaceAdded} />
        </div>
      )}
    </div>
  );
}
