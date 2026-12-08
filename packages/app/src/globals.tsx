import {
  createContext,
  useContext,
  type ComponentType,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Button, Input, Textarea } from "@messenger/shadcn/ui";
import { UserAvatar, type UserAvatarProps } from "@/components/shared/user-avatar";

import { RoomIcon, type RoomIconProps } from "@/components/shared/room-icon";

export interface Components {
  RoomIcon: ComponentType<RoomIconProps>;
  UserAvatar: ComponentType<UserAvatarProps>;
  Button: ComponentType<ComponentProps<typeof Button>>;
  Textarea: ComponentType<ComponentProps<typeof Textarea>>;
  Input: ComponentType<ComponentProps<typeof Input>>;
}
export const defaults: Components = {
  UserAvatar,
  RoomIcon,
  Button,
  Input,
  Textarea,
};
const Registry = createContext(defaults);
export interface MessengerGlobalsProps {
  children: ReactNode;
  components?: Partial<Components>;
}
export function MessengerGlobals({ components, children }: MessengerGlobalsProps) {
  const parent = useContext(Registry);
  const value = components ? { ...parent, ...components } : parent;
  return <Registry.Provider value={value}>{children}</Registry.Provider>;
}
export function useMessengerComponents() {
  return useContext(Registry);
}
