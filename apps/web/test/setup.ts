import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// 느린 PC(Docker 빌드 안에서 테스트 76파일을 한꺼번에 돌릴 때)에서는 화면이 1초 안에 안 뜰 수 있다.
// findBy·waitFor 기다림을 5초로 늘린다. 빠른 PC에서는 그대로 빨리 끝난다.
configure({ asyncUtilTimeout: 5000 });
