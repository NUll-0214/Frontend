import { Button, ButtonLink, ErrorState } from "@/shared/ui";

export function NotFound() {
  return (
    <ErrorState
      title="찾을 수 없는 주소예요"
      message="링크가 잘못됐을 수 있어요. 학생이라면 교수님께 받은 링크를 다시 열어 주세요."
      action={<ButtonLink to="/">현황으로</ButtonLink>}
    />
  );
}

/** 화면이 예외로 깨졌을 때. 응시 중이었다면 새로고침하면 서버에 저장된 곳부터 이어진다. */
export function RouteError() {
  return (
    <ErrorState
      title="화면을 다시 불러와야 해요"
      message="잠깐 문제가 생겼어요. 이미 보낸 답은 저장돼 있으니, 새로고침하면 멈춘 곳부터 이어서 할 수 있어요."
      action={<Button onClick={() => window.location.reload()}>새로고침</Button>}
    />
  );
}
