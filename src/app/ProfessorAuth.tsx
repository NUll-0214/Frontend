// 교수 인증 안내(이슈 #6, 할 일 표 F21).
// 서버가 교수 토큰을 켜 두었는데 저장된 토큰이 없거나 틀리면, 교수용 API가 401 `PROFESSOR_UNAUTHORIZED`를 준다.
// 어느 교수 화면에서든 그 오류가 나면 "교수 인증이 필요해요" 한 문장 + 토큰 칸 + 저장 하나를 띄운다(평소엔 안 보임).
// 저장하면 토큰을 이 기기에 두고 화면의 데이터를 다시 불러온다.
import { useId, useState, type FormEvent } from "react";
import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { Button, Field, inputClass } from "@/shared/ui";
import { ApiError } from "@/services/api/ExplainApi";
import { saveProfessorToken } from "@/services/api/professorToken";
import s from "./professorAuth.module.css";

/** 교수 토큰이 없거나 틀려서 막힌 요청인가. */
export function isProfessorUnauthorized(e: unknown): boolean {
  return e instanceof ApiError && e.code === "PROFESSOR_UNAUTHORIZED";
}

/**
 * 앱의 QueryClient. 조회·저장 어느 쪽이든 교수 인증 오류가 나면 `onProfessorUnauthorized`를 부른다.
 * 없는 주소(404)와 교수 인증 오류는 다시 물어도 같으니 재시도하지 않는다.
 */
export function createQueryClient(onProfessorUnauthorized: () => void): QueryClient {
  const onError = (e: unknown) => {
    if (isProfessorUnauthorized(e)) onProfessorUnauthorized();
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        retry: (n, e) => !(e instanceof ApiError && e.isNotFound) && !isProfessorUnauthorized(e) && n < 2,
      },
    },
  });
}

/** 교수 토큰을 넣는 안내. `open`일 때만 그린다. */
export function ProfessorAuthPrompt({
  open,
  onSaved,
  save = saveProfessorToken,
}: {
  open: boolean;
  onSaved: () => void;
  save?: (token: string) => boolean;
}) {
  const [token, setToken] = useState("");
  const titleId = useId();
  if (!open) return null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return;
    save(token);
    setToken("");
    onSaved();
  };
  return (
    <div className={s.prompt} role="dialog" aria-labelledby={titleId}>
      <form onSubmit={submit} className={s.form}>
        <p id={titleId} className={s.title}>
          교수 인증이 필요해요
        </p>
        <Field label="교수 토큰">
          <input
            className={inputClass}
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            autoFocus
          />
        </Field>
        <Button type="submit" disabled={!token.trim()}>
          저장
        </Button>
      </form>
    </div>
  );
}
