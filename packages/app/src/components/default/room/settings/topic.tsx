import { LinkifiedText } from "@/components/shared/linkified-text";

export function RoomTopic({ topic }: { topic: string }) {
  return (
    <p className="self-stretch text-start text-sm wrap-anywhere whitespace-pre-wrap">
      <LinkifiedText text={topic} />
    </p>
  );
}
