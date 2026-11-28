/** 후임자 화면. #7이 여기에 붙는다. */
import { useParams, useSearchParams } from "react-router";

export function SuccessorPage() {
  const { handoverId } = useParams<{ handoverId: string }>();
  const [search] = useSearchParams();
  const token = search.get("token");
  return <div data-page="successor" data-id={handoverId} data-token={token ?? undefined} />;
}
