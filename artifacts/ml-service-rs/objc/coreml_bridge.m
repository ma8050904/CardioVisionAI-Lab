#import <CoreML/CoreML.h>
#import <Foundation/Foundation.h>
#include <CommonCrypto/CommonDigest.h>
#include <fcntl.h>
#include <pthread/qos.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

void cardio_set_startup_qos(void) {
    (void)pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE, 0);
}

#include <sys/mman.h>
#include <sys/stat.h>

int cardio_sha256_file(const char *path, uint8_t out_digest[CC_SHA256_DIGEST_LENGTH]) {
    if (path == NULL || out_digest == NULL) {
        return 0;
    }
    int fd = open(path, O_RDONLY);
    if (fd < 0) {
        return 0;
    }
    struct stat st;
    if (fstat(fd, &st) != 0) {
        close(fd);
        return 0;
    }
    size_t file_size = (size_t)st.st_size;
    CC_SHA256_CTX ctx;
    CC_SHA256_Init(&ctx);
    if (file_size == 0) {
        close(fd);
        CC_SHA256_Final(out_digest, &ctx);
        return 1;
    }

    // Zero-copy mmap + sequential advice avoids kernel->user read() copies on large weights.
    void *mapped = mmap(NULL, file_size, PROT_READ, MAP_PRIVATE, fd, 0);
    if (mapped != MAP_FAILED) {
        (void)madvise(mapped, file_size, MADV_SEQUENTIAL);
        const uint8_t *ptr = (const uint8_t *)mapped;
        size_t offset = 0;
        const size_t stride = 64 * 1024 * 1024;
        while (offset < file_size) {
            size_t chunk = file_size - offset;
            if (chunk > stride) {
                chunk = stride;
            }
            CC_SHA256_Update(&ctx, ptr + offset, (CC_LONG)chunk);
            offset += chunk;
        }
        (void)munmap(mapped, file_size);
        close(fd);
        CC_SHA256_Final(out_digest, &ctx);
        return 1;
    }

    (void)fcntl(fd, F_RDAHEAD, 1);
    const size_t chunk_size = 4 * 1024 * 1024;
    uint8_t *buffer = (uint8_t *)malloc(chunk_size);
    if (buffer == NULL) {
        close(fd);
        return 0;
    }
    int ok = 1;
    for (;;) {
        ssize_t n = read(fd, buffer, chunk_size);
        if (n > 0) {
            CC_SHA256_Update(&ctx, buffer, (CC_LONG)n);
        } else if (n == 0) {
            break;
        } else {
            ok = 0;
            break;
        }
    }
    free(buffer);
    close(fd);
    if (!ok) {
        return 0;
    }
    CC_SHA256_Final(out_digest, &ctx);
    return 1;
}

typedef struct {
    const char *name;
    const size_t *shape;
    size_t rank;
    float *data;
    size_t count;
} CardioOutput;

@interface CardioModelHandle : NSObject
@property(nonatomic, strong) MLModel *model;
@property(nonatomic, strong) NSURL *temporaryModelURL;
@end

@implementation CardioModelHandle
- (void)dealloc {
    _model = nil;
    if (_temporaryModelURL != nil) {
        // Core ML generated this temporary bundle for this handle.
        [[NSFileManager defaultManager] removeItemAtURL:_temporaryModelURL error:nil];
    }
}
@end

static void set_error(char *buffer, size_t capacity, NSString *message) {
    const char *utf8 = message.UTF8String;
    snprintf(buffer, capacity, "%s", utf8 == NULL ? "Core ML operation failed" : utf8);
}

static NSArray<NSNumber *> *array_shape(const size_t *shape, size_t rank) {
    NSMutableArray<NSNumber *> *sizes = [NSMutableArray arrayWithCapacity:rank];
    for (size_t axis = 0; axis < rank; ++axis) {
        [sizes addObject:@(shape[axis])];
    }
    return sizes;
}

static NSArray<NSNumber *> *packed_strides(const size_t *shape, size_t rank) {
    NSMutableArray<NSNumber *> *strides = [NSMutableArray arrayWithCapacity:rank];
    size_t stride = 1;
    for (size_t axis = rank; axis > 0; --axis) {
        [strides insertObject:@(stride) atIndex:0];
        stride *= shape[axis - 1];
    }
    return strides;
}

static BOOL is_safe_cache_key(const char *key) {
    if (key == NULL || key[0] == '\0') {
        return NO;
    }
    for (const unsigned char *p = (const unsigned char *)key; *p != '\0'; ++p) {
        BOOL ok = (*p >= 'a' && *p <= 'z')
               || (*p >= 'A' && *p <= 'Z')
               || (*p >= '0' && *p <= '9')
               || *p == '-' || *p == '_';
        if (!ok) {
            return NO;
        }
    }
    return YES;
}

static NSURL *compiled_cache_directory(void) {
    NSArray<NSString *> *paths = NSSearchPathForDirectoriesInDomains(
        NSCachesDirectory, NSUserDomainMask, YES);
    if (paths.count == 0) {
        return nil;
    }
    NSString *dir = [[paths.firstObject stringByAppendingPathComponent:@"CardioVisionAI"]
        stringByAppendingPathComponent:@"compiled-models"];
    NSError *error = nil;
    if (![[NSFileManager defaultManager] createDirectoryAtPath:dir
                                   withIntermediateDirectories:YES
                                                    attributes:nil
                                                         error:&error]) {
        return nil;
    }
    return [NSURL fileURLWithPath:dir isDirectory:YES];
}

static void prune_stale_cached_models(NSURL *cacheDir, NSString *cacheKey, NSString *keepName) {
    NSRange sep = [cacheKey rangeOfString:@"-" options:NSBackwardsSearch];
    if (sep.location == NSNotFound || sep.location == 0) {
        return;
    }
    NSString *prefix = [cacheKey substringToIndex:sep.location + 1];
    NSFileManager *fm = [NSFileManager defaultManager];
    NSArray<NSString *> *entries = [fm contentsOfDirectoryAtPath:cacheDir.path error:nil];
    for (NSString *entry in entries) {
        if ([entry hasPrefix:prefix] && [entry hasSuffix:@".mlmodelc"] && ![entry isEqualToString:keepName]) {
            [fm removeItemAtURL:[cacheDir URLByAppendingPathComponent:entry isDirectory:YES] error:nil];
        }
    }
}

void *cardio_model_load(const char *path, const char *cache_key, int units, char *message, size_t capacity) {
    @autoreleasepool {
        @try {
            NSError *error = nil;
            CardioModelHandle *handle = [[CardioModelHandle alloc] init];
            MLModelConfiguration *config = [[MLModelConfiguration alloc] init];
            config.computeUnits = (MLComputeUnits)units;

            NSURL *sourceURL = [NSURL fileURLWithFileSystemRepresentation:path isDirectory:YES relativeToURL:nil];
            if ([sourceURL.pathExtension isEqualToString:@"mlmodelc"]) {
                handle.model = [MLModel modelWithContentsOfURL:sourceURL configuration:config error:&error];
                if (handle.model == nil) {
                    set_error(message, capacity, error.localizedDescription);
                    return NULL;
                }
                return (__bridge_retained void *)handle;
            }

            NSURL *cacheDir = is_safe_cache_key(cache_key) ? compiled_cache_directory() : nil;
            NSString *cacheKeyStr = cacheDir != nil ? [NSString stringWithUTF8String:cache_key] : nil;
            NSString *cachedName = cacheKeyStr != nil ? [cacheKeyStr stringByAppendingString:@".mlmodelc"] : nil;
            NSURL *cachedURL = cachedName != nil ? [cacheDir URLByAppendingPathComponent:cachedName isDirectory:YES] : nil;

            NSFileManager *fm = [NSFileManager defaultManager];
            if (cachedURL != nil) {
                BOOL isDir = NO;
                if ([fm fileExistsAtPath:cachedURL.path isDirectory:&isDir] && isDir) {
                    handle.model = [MLModel modelWithContentsOfURL:cachedURL configuration:config error:&error];
                    if (handle.model != nil) {
                        return (__bridge_retained void *)handle;
                    }
                    // Corrupted or stale compiled bundle; remove and recompile cleanly.
                    [fm removeItemAtURL:cachedURL error:nil];
                    error = nil;
                }
            }

            NSURL *compiledTempURL = [MLModel compileModelAtURL:sourceURL error:&error];
            if (compiledTempURL == nil) {
                set_error(message, capacity, error.localizedDescription);
                return NULL;
            }

            NSURL *loadURL = compiledTempURL;
            if (cachedURL != nil) {
                prune_stale_cached_models(cacheDir, cacheKeyStr, cachedName);
                NSError *moveError = nil;
                if ([fm moveItemAtURL:compiledTempURL toURL:cachedURL error:&moveError]) {
                    loadURL = cachedURL;
                } else if ([fm fileExistsAtPath:cachedURL.path]) {
                    // Another process finished populating the same cache key concurrently.
                    [fm removeItemAtURL:compiledTempURL error:nil];
                    loadURL = cachedURL;
                } else {
                    handle.temporaryModelURL = compiledTempURL;
                }
            } else {
                handle.temporaryModelURL = compiledTempURL;
            }

            handle.model = [MLModel modelWithContentsOfURL:loadURL configuration:config error:&error];
            if (handle.model == nil) {
                if (loadURL == cachedURL) {
                    [fm removeItemAtURL:cachedURL error:nil];
                }
                set_error(message, capacity, error.localizedDescription);
                return NULL;
            }
            return (__bridge_retained void *)handle;
        } @catch (NSException *exception) {
            set_error(message, capacity, exception.reason);
            return NULL;
        }
    }
}

void cardio_model_release(void *handle) {
    @autoreleasepool {
        (void)CFBridgingRelease(handle);
    }
}

int cardio_model_predict(void *handle, const char *input_name, const float *data,
                         size_t count, const size_t *shape, size_t rank,
                         const CardioOutput *outputs, size_t output_count,
                         char *message, size_t capacity) {
    @autoreleasepool {
        @try {
            NSError *error = nil;
            MLMultiArray *input = [[MLMultiArray alloc] initWithShape:array_shape(shape, rank)
                                                           dataType:MLMultiArrayDataTypeFloat32
                                                              error:&error];
            if (input == nil) {
                set_error(message, capacity, error.localizedDescription);
                return 0;
            }
            __block BOOL copied = NO;
            [input getMutableBytesWithHandler:^(void *bytes, NSInteger size, NSArray<NSNumber *> *strides) {
                if (size >= 0 && (size_t)size >= count * sizeof(float)
                        && [strides isEqualToArray:packed_strides(shape, rank)]) {
                    memcpy(bytes, data, count * sizeof(float));
                    copied = YES;
                }
            }];
            if (!copied) {
                set_error(message, capacity, @"Unexpected Core ML input array layout");
                return 0;
            }
            NSString *name = [NSString stringWithUTF8String:input_name];
            MLDictionaryFeatureProvider *features = [[MLDictionaryFeatureProvider alloc]
                initWithDictionary:@{name: [MLFeatureValue featureValueWithMultiArray:input]} error:&error];
            if (features == nil) {
                set_error(message, capacity, error.localizedDescription);
                return 0;
            }
            CardioModelHandle *loaded = (__bridge CardioModelHandle *)handle;
            id<MLFeatureProvider> result = [loaded.model predictionFromFeatures:features error:&error];
            if (result == nil) {
                set_error(message, capacity, error.localizedDescription);
                return 0;
            }
            for (size_t i = 0; i < output_count; ++i) {
                const CardioOutput *out = &outputs[i];
                NSString *output_name = [NSString stringWithUTF8String:out->name];
                MLMultiArray *value = [result featureValueForName:output_name].multiArrayValue;
                NSArray<NSNumber *> *expected_shape = array_shape(out->shape, out->rank);
                if (value == nil || (size_t)value.count != out->count || ![value.shape isEqualToArray:expected_shape]) {
                    set_error(message, capacity, [NSString stringWithFormat:@"Unexpected output shape for %@", output_name]);
                    return 0;
                }
                MLMultiArray *destination = [[MLMultiArray alloc]
                    initWithDataPointer:out->data
                                  shape:expected_shape
                               dataType:MLMultiArrayDataTypeFloat32
                                strides:packed_strides(out->shape, out->rank)
                            deallocator:nil
                                  error:&error];
                if (destination == nil) {
                    set_error(message, capacity, error.localizedDescription);
                    return 0;
                }
                [value transferToMultiArray:destination];
            }
            return 1;
        } @catch (NSException *exception) {
            set_error(message, capacity, exception.reason);
            return 0;
        }
    }
}
