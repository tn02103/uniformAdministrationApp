import { getRounds } from "bcrypt";
import { DUMMY_PASSWORD_HASH, hashPassword } from "./user";

it("DUMMY_PASSWORD_HASH has the cost factor of the real password hashes", async () => {
    expect(getRounds(DUMMY_PASSWORD_HASH)).toBe(getRounds(await hashPassword("Test!234")));
});
