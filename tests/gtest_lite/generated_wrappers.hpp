/* gtest_lite: just enough of the GoogleTest API to build and run
 * patches/0000's src/unit/test_ae_file_events.cpp where GoogleTest is not
 * installed (the Mac gate). Upstream builds that file with real gtest.
 * Supports TEST_F, ASSERT_/EXPECT_ EQ/NE/TRUE and GTEST_SKIP() << "why". */
#pragma once

/* First, as in upstream's generated_wrappers.hpp: g++ on Linux predefines
 * _GNU_SOURCE, and fmacros.h must be read before <features.h> is. */
#include "fmacros.h"

#include <cstdio>
#include <functional>
#include <sstream>
#include <string>
#include <vector>

namespace testing {

class Test {
  public:
    virtual ~Test() = default;
    virtual void SetUp() {}
    virtual void TearDown() {}
    virtual void TestBody() = 0;
};

struct State {
    bool failed = false;
    bool skipped = false;
    std::vector<std::pair<std::string, std::function<Test *()>>> tests;
    static State &get() {
        static State s;
        return s;
    }
};

struct Registrar {
    Registrar(const char *name, std::function<Test *()> make) { State::get().tests.emplace_back(name, make); }
};

/* Swallows "<< message" after a failed check or a skip. */
struct Sink {
    std::ostringstream os;
    template <typename T> Sink &operator<<(const T &v) {
        os << v;
        return *this;
    }
};

inline Sink &fail(const char *file, int line, const char *text) {
    static Sink sink;
    State::get().failed = true;
    std::fprintf(stderr, "%s:%d: check failed: %s\n", file, line, text);
    return sink;
}

inline Sink &skip() {
    static Sink sink;
    State::get().skipped = true;
    return sink;
}

/* "return SkipHelper() = skip() << why;" has type void: << binds first. */
struct SkipHelper {
    void operator=(const Sink &) const {}
};

/* Runs every TEST_F; returns the number that failed. */
inline int RunAll() {
    State &s = State::get();
    int failed = 0, skipped = 0, n = 0;
    for (auto &entry : s.tests) {
        n++;
        s.failed = s.skipped = false;
        Test *t = entry.second();
        t->SetUp();
        if (!s.failed) t->TestBody();
        t->TearDown();
        delete t;
        std::printf("[ %s ] %s\n", s.failed ? "FAILED " : s.skipped ? "SKIPPED" : "OK     ", entry.first.c_str());
        failed += s.failed;
        skipped += s.skipped && !s.failed;
    }
    std::printf("# gtest_lite: %d/%d passed, %d skipped\n", n - failed - skipped, n, skipped);
    return failed;
}

} // namespace testing

/* "switch (0) case 0: default:" keeps an unbraced outer if/else unambiguous,
 * the same trick GoogleTest uses. */
#define GTL_BLOCK_ \
    switch (0)     \
    case 0:        \
    default:
#define EXPECT_TRUE(c) \
    GTL_BLOCK_         \
    if (c) {           \
    } else             \
        ::testing::fail(__FILE__, __LINE__, #c)
#define EXPECT_EQ(a, b) EXPECT_TRUE((a) == (b))
#define EXPECT_NE(a, b) EXPECT_TRUE((a) != (b))
#define ASSERT_TRUE(c)                                     \
    GTL_BLOCK_                                             \
    if (c) {                                               \
    } else                                                 \
        return (void)::testing::fail(__FILE__, __LINE__, #c)
#define ASSERT_EQ(a, b) ASSERT_TRUE((a) == (b))
#define ASSERT_NE(a, b) ASSERT_TRUE((a) != (b))
/* No if/else here, as in GoogleTest: "if (c) GTEST_SKIP() << why;" must not
 * trip -Wdangling-else (gcc 15 warns through the switch trick). */
#define GTEST_SKIP() return ::testing::SkipHelper() = ::testing::skip()

#define TEST_F(fixture, name)                                                                                     \
    class fixture##_##name##_Test : public fixture {                                                              \
      public:                                                                                                     \
        void TestBody() override;                                                                                 \
    };                                                                                                            \
    static ::testing::Registrar fixture##_##name##_registrar(#fixture "." #name,                                  \
                                                             [] { return new fixture##_##name##_Test(); });      \
    void fixture##_##name##_Test::TestBody()
