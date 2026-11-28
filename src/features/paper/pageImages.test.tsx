import type { ReactNode } from "react";
import { render } from "@testing-library/react";
import type { SubmissionBody } from "@/domain/types";
import type { ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { RegionCrop, pageImageUrl } from "@/shared/ui/RegionCrop";
import { PageThumb } from "./PageThumb";
import { Paper } from "./Paper";

// 백엔드가 다른 주소에 있을 때(VITE_API_BASE)처럼 assetUrl이 앞에 주소를 붙인다.
const BASE = "https://api.example.test";
const api = { assetUrl: (p: string) => (p.startsWith("http") ? p : BASE + p) } as unknown as ExplainApi;
const services = { api } as Services;

function withServices(node: ReactNode) {
  return render(<ServicesProvider services={services}>{node}</ServicesProvider>);
}

function imgSrcs(container: HTMLElement) {
  return [...container.querySelectorAll("img")].map((i) => i.getAttribute("src"));
}

describe("쪽 그림 주소는 assetUrl을 거친다", () => {
  it("잘라 낸 조각(RegionCrop)", () => {
    const { container } = withServices(<RegionCrop src={pageImageUrl("s1", 2, 1400)} box={[0.1, 0.1, 0.5, 0.3]} />);
    expect(imgSrcs(container)).toEqual([`${BASE}/api/sessions/s1/pages/2.png?w=1400`]);
  });

  it("쪽 썸네일(PageThumb)", () => {
    const { container } = withServices(<PageThumb sheet={{ page: 1, aspect: 1.4, thumb_url: "/api/sessions/s1/pages/1.png?w=200" }} marks={[]} width={48} />);
    expect(imgSrcs(container)).toEqual([`${BASE}/api/sessions/s1/pages/1.png?w=200`]);
  });

  it("종이의 쪽 그림(Paper)", () => {
    const body: SubmissionBody = {
      title: "손풀이",
      material: "pages",
      pages: [],
      files: [],
      sheets: [{ page: 1, width: 595, height: 842, image_url: "/api/sessions/s1/pages/1.png", blocks: [] }],
    };
    const { container } = withServices(<Paper body={body} marks={[]} />);
    expect(imgSrcs(container)).toEqual([`${BASE}/api/sessions/s1/pages/1.png?w=1600`]);
  });

  it("이미 완전한 주소는 그대로 둔다", () => {
    const { container } = withServices(<RegionCrop src="https://cdn.example.test/p.png" box={[0, 0, 1, 1]} />);
    expect(imgSrcs(container)).toEqual(["https://cdn.example.test/p.png"]);
  });
});
