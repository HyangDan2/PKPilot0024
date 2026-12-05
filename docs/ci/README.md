# GitHub Pages 배포 설정

이 저장소는 `vite.config.ts`의 `base: './'` 덕분에 프로젝트 페이지
(`https://hyangdan2.github.io/PKPilot0024/`)에서 그대로 동작합니다.

## 1. 워크플로

- 정본: `docs/ci/deploy-workflow.yml.txt`
- 이 저장소의 GitHub App 토큰에는 `workflows` 스코프가 없어 `.github/workflows/deploy.yml`을
  직접 푸시할 수 없었습니다(`refusing to allow a GitHub App to create or update workflow`).
  아래 3절 절차로 GitHub 웹 UI에서 한 번 등록하면 됩니다.

워크플로는 `main` push 시 다음을 실행합니다.

```
npm ci → npm test → npm run build → upload-pages-artifact → deploy-pages
```

## 2. 저장소 설정

1. Settings → Pages → **Build and deployment → Source: GitHub Actions**
2. Settings → Actions → General → **Workflow permissions: Read and write**
   (Pages 배포는 `pages: write`, `id-token: write` 권한을 워크플로가 직접 선언합니다.)
3. 첫 push 후 Actions 탭에서 `Deploy to GitHub Pages` 실행 확인
4. 배포 URL: `https://hyangdan2.github.io/PKPilot0024/`

## 3. 워크플로 파일이 거부될 때

`refusing to allow ... workflow` 오류가 나면 토큰에 `workflows` 스코프가 없는 것입니다.

```bash
git rm --cached .github/workflows/deploy.yml
rm -rf .github
git commit -m "chore: keep the Pages workflow as a docs copy"
git push origin main
```

그 뒤 GitHub 웹 UI에서 `docs/ci/deploy-workflow.yml.txt` 내용을
`.github/workflows/deploy.yml`로 붙여넣어 커밋하면 Actions가 활성화됩니다.
