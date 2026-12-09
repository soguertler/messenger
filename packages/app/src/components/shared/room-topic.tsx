import { Text } from "@/components/shared/text";

export function RoomTopic({ topic, className = "" }: { topic: string; className?: string }) {
  return (
    <Text text={topic} className={`text-sm wrap-anywhere ${className}`} openWebLinksInNewTab />
  );
}
