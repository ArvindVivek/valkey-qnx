#include "generated_wrappers.hpp"

extern "C" {
#include "monotonic.h"
}

int main() {
    monotonicInit();
    return ::testing::RunAll() ? 1 : 0;
}
