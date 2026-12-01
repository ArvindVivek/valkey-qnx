/* probe_rand.c: what does rand() return right after srand(0)?
 * lpNextRandom() (src/listpack.c) picks an element when
 *   (double)rand() / RAND_MAX <= (double)remaining / available
 * so with remaining == 0 it still picks one whenever rand() returns 0. */
#include <stdio.h>
#include <stdlib.h>

int main(void) {
    printf("RAND_MAX = %d\n", RAND_MAX);
    for (unsigned seed = 0; seed < 3; seed++) {
        srand(seed);
        int a = rand(), b = rand(), c = rand();
        printf("srand(%u): rand() = %d, %d, %d\n", seed, a, b, c);
    }
    srand(0);
    double randomDouble = ((double)rand()) / RAND_MAX;
    double threshold = ((double)0) / 3; /* remaining = 0, available = 3 */
    printf("after srand(0): randomDouble = %g, threshold = %g, (randomDouble <= threshold) = %d\n", randomDouble,
           threshold, randomDouble <= threshold);
    return 0;
}
