import type { RoomIconProps } from "@/components/shared/room-icon";
import { useMessengerComponents } from "@/globals";

export type RoomHeaderProps = RoomIconProps;

export function RoomHeader({ room }: RoomHeaderProps) {
  const { RoomIcon } = useMessengerComponents();
  return (
    <h1>
      <RoomIcon room={room} />
      <span className="truncate">{room.name}</span>
    </h1>
  );
}
