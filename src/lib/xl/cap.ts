import { createContext, useContext } from "react";

/** 엑셀에 옮기려고 화면을 따로 그리는 중인가. 이때는 접힌 목록을 모두 펴고, 고르는 단추 대신 고를 수 있는 내용을 다 보인다. */
export const Cap = createContext(false);
export const useCap = () => useContext(Cap);
