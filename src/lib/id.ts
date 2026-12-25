/**
 * 새 항목의 짧은 id. 팀원 PC 에서 http://팀장PC주소:5173 으로 열면 crypto.randomUUID 가 없어서(https 와 localhost 에만 있다)
 * 어디서나 되는 getRandomValues 를 쓴다.
 */
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16).padStart(2, "0")).join("");
