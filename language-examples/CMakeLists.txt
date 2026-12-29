cmake_minimum_required(VERSION 3.21)
project(LLHFExamples LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

# Build GoogleTest locally into this workspace; no FetchContent or global installation.
set(LLHF_GTEST_SOURCE_DIR "C:/CCppLib/googletest" CACHE PATH "GoogleTest source checkout")
if(NOT EXISTS "${LLHF_GTEST_SOURCE_DIR}/CMakeLists.txt")
    message(FATAL_ERROR "Set LLHF_GTEST_SOURCE_DIR to your GoogleTest source checkout.")
endif()
set(BUILD_GMOCK OFF CACHE BOOL "" FORCE)
set(INSTALL_GTEST OFF CACHE BOOL "" FORCE)
set(gtest_force_shared_crt ON CACHE BOOL "" FORCE)
add_subdirectory("${LLHF_GTEST_SOURCE_DIR}" "${CMAKE_BINARY_DIR}/googletest" EXCLUDE_FROM_ALL)

# Workspace folders (LLHF_SRC_DIR, LLHF_TEST_DIR, LLHF_INC_DIR), written by LLHF from
# LLHF.workspaceSubpaths; the defaults only cover a workspace LLHF has not set up yet.
include("${CMAKE_CURRENT_SOURCE_DIR}/llhf-paths.cmake" OPTIONAL)
if(NOT DEFINED LLHF_SRC_DIR)
    set(LLHF_SRC_DIR "${CMAKE_CURRENT_SOURCE_DIR}/src")
endif()
if(NOT DEFINED LLHF_TEST_DIR)
    set(LLHF_TEST_DIR "${CMAKE_CURRENT_SOURCE_DIR}/test")
endif()
if(NOT DEFINED LLHF_INC_DIR)
    set(LLHF_INC_DIR "${CMAKE_CURRENT_SOURCE_DIR}/LLHF-inc")
endif()

enable_testing()
include(GoogleTest)
file(GLOB LLHF_CPP_TESTS CONFIGURE_DEPENDS "${LLHF_TEST_DIR}/*_test.cpp")
foreach(test_source IN LISTS LLHF_CPP_TESTS)
    get_filename_component(test_stem "${test_source}" NAME_WE)
    string(REGEX REPLACE "[^A-Za-z0-9_]" "_" test_stem "${test_stem}")
    set(test_target "llhf_${test_stem}")
    # Each test includes its solution .cpp; do not compile that solution a second time.
    add_executable("${test_target}" "${test_source}")
    target_include_directories("${test_target}" PRIVATE "${LLHF_INC_DIR}")
    target_link_libraries("${test_target}" PRIVATE GTest::gtest_main)
    gtest_discover_tests("${test_target}" TEST_PREFIX "${test_target}." DISCOVERY_MODE PRE_TEST)
endforeach()
